import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ActorType,
  GitHubLinkKind,
  Prisma,
  WorkflowCategory as PrismaWorkflowCategory,
  type GitHubRepoLink,
  type GitHubTaskLink,
  type GitHubWebhookDelivery,
} from "@prisma/client";
import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import {
  githubDiffFileInputSchema,
  isValidKeyPrefix,
  normalizeColumnKey,
  normalizeKeyPrefix,
  type BoardGitHubIntegrationResponse,
  type GitHubDiffFileInput,
  type GitHubLinkKindDto,
  type GitHubRepoLinkDto,
  type GitHubTaskLinkDto,
  type GitHubWebhookDeliveryDto,
  type TaskGitHubActivityResponse,
  type UpsertGitHubRepoLinkInput,
  type UpsertGitHubRepoLinkResponse,
} from "../../../shared/contracts";
import { extractTaskKeys } from "../../../shared/github-utils";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  type AuthenticatedActor,
} from "../auth/policies";
import { boardInclude, serializeBoard } from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { DiffQueueService, serializeDiffJob } from "./diff-queue.service";

const GITHUB_SYSTEM_ACTOR: AuthenticatedActor = {
  id: "system:github-app",
  email: "github-app@folio.local",
  name: "GitHub App",
  actorType: ActorType.SYSTEM,
};

function serializeRepoLink(row: GitHubRepoLink): GitHubRepoLinkDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    boardId: row.boardId,
    installationId: row.installationId,
    repositoryId: row.repositoryId,
    owner: row.owner,
    repo: row.repo,
    fullName: row.fullName,
    autoMoveToReview: row.autoMoveToReview,
    summarizeDiffs: row.summarizeDiffs,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function fromLinkKind(kind: GitHubLinkKind): GitHubLinkKindDto {
  switch (kind) {
    case GitHubLinkKind.COMMIT:
      return "commit";
    case GitHubLinkKind.CHECK_RUN:
      return "check_run";
    default:
      return "pull_request";
  }
}

function serializeTaskLink(row: GitHubTaskLink): GitHubTaskLinkDto {
  return {
    id: row.id,
    taskId: row.taskId,
    kind: fromLinkKind(row.kind),
    externalId: row.externalId,
    number: row.number,
    title: row.title,
    url: row.url,
    state: row.state,
    headSha: row.headSha,
    branch: row.branch,
    authorLogin: row.authorLogin,
    checkConclusion: row.checkConclusion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeDelivery(
  row: GitHubWebhookDelivery,
): GitHubWebhookDeliveryDto {
  return {
    id: row.id,
    deliveryId: row.deliveryId,
    eventName: row.eventName,
    repositoryId: row.repositoryId,
    boardId: row.boardId,
    status: row.status,
    resultSummary: (row.resultSummary as Record<string, unknown>) ?? {},
    receivedAt: row.receivedAt.toISOString(),
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
  };
}

export function computeGitHubSignature256(
  rawBody: Buffer | string,
  secret: string,
): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex");
  return `sha256=${digest}`;
}

export function verifyGitHubSignature256(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!rawBody || !signatureHeader || !secret) return false;
  if (!signatureHeader.startsWith("sha256=")) return false;
  const expected = Buffer.from(computeGitHubSignature256(rawBody, secret), "utf8");
  const actual = Buffer.from(signatureHeader.trim(), "utf8");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

@Injectable()
export class GitHubService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
    private readonly diffQueue: DiffQueueService,
  ) {}

  async getBoardIntegration(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<BoardGitHubIntegrationResponse> {
    await this.policy.requireBoardAccess(actor, boardId, "board:read");
    const [link, deliveries, diffJobs] = await Promise.all([
      this.prisma.gitHubRepoLink.findUnique({ where: { boardId } }),
      this.prisma.gitHubWebhookDelivery.findMany({
        where: { boardId },
        orderBy: { receivedAt: "desc" },
        take: 15,
      }),
      this.prisma.gitHubDiffJob.findMany({
        where: { boardId },
        orderBy: { queuedAt: "desc" },
        take: 15,
      }),
    ]);

    return {
      link: link ? serializeRepoLink(link) : null,
      webhookPath: "/webhooks/github",
      deliveries: deliveries.map(serializeDelivery),
      diffJobs: diffJobs.map(serializeDiffJob),
    };
  }

  async upsertBoardRepoLink(
    actor: AuthenticatedActor,
    boardId: string,
    input: UpsertGitHubRepoLinkInput,
  ): Promise<UpsertGitHubRepoLinkResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:update",
    );

    const conflictingRepo = await this.prisma.gitHubRepoLink.findUnique({
      where: { repositoryId: input.repositoryId },
    });
    if (conflictingRepo && conflictingRepo.boardId !== boardId) {
      throw new ConflictException(
        `GitHub repository "${input.owner}/${input.repo}" (ID ${input.repositoryId}) is already linked to another board (one-repo-per-board enforced).`,
      );
    }

    const existingForBoard = await this.prisma.gitHubRepoLink.findUnique({
      where: { boardId },
    });
    const generatedSecret =
      input.webhookSecret?.trim() ||
      existingForBoard?.webhookSecret ||
      `ghwh_${randomBytes(24).toString("hex")}`;
    const exposeSecret = !existingForBoard || Boolean(input.webhookSecret);

    const fullName = `${input.owner.trim()}/${input.repo.trim()}`;
    const saved = await this.prisma.gitHubRepoLink.upsert({
      where: { boardId },
      create: {
        workspaceId,
        boardId,
        createdByUserId: actor.id,
        installationId: input.installationId.trim(),
        repositoryId: input.repositoryId.trim(),
        owner: input.owner.trim(),
        repo: input.repo.trim(),
        fullName,
        webhookSecret: generatedSecret,
        autoMoveToReview: input.autoMoveToReview,
        summarizeDiffs: input.summarizeDiffs,
      },
      update: {
        installationId: input.installationId.trim(),
        repositoryId: input.repositoryId.trim(),
        owner: input.owner.trim(),
        repo: input.repo.trim(),
        fullName,
        webhookSecret: generatedSecret,
        autoMoveToReview: input.autoMoveToReview,
        summarizeDiffs: input.summarizeDiffs,
      },
    });

    await this.activity.record(this.prisma, {
      workspaceId,
      boardId,
      actor,
      entityType: "board",
      entityId: boardId,
      action: "github.repo_linked",
      changes: {
        fullName: saved.fullName,
        repositoryId: saved.repositoryId,
        installationId: saved.installationId,
      },
    });

    return {
      link: serializeRepoLink(saved),
      webhookSecret: exposeSecret ? generatedSecret : undefined,
      webhookPath: "/webhooks/github",
    };
  }

  async deleteBoardRepoLink(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<{ unlinked: boolean }> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:update",
    );
    const existing = await this.prisma.gitHubRepoLink.findUnique({
      where: { boardId },
    });
    if (!existing) {
      return { unlinked: false };
    }
    await this.prisma.gitHubRepoLink.delete({ where: { boardId } });
    await this.activity.record(this.prisma, {
      workspaceId,
      boardId,
      actor,
      entityType: "board",
      entityId: boardId,
      action: "github.repo_unlinked",
      changes: { fullName: existing.fullName, repositoryId: existing.repositoryId },
    });
    return { unlinked: true };
  }

  async getTaskGitHubActivity(
    actor: AuthenticatedActor,
    taskId: string,
  ): Promise<TaskGitHubActivityResponse> {
    await this.policy.requireTaskAccess(actor, taskId, "task:read");
    const [links, diffJobs] = await Promise.all([
      this.prisma.gitHubTaskLink.findMany({
        where: { taskId },
        orderBy: { updatedAt: "desc" },
      }),
      this.prisma.gitHubDiffJob.findMany({
        where: { taskId },
        orderBy: { queuedAt: "desc" },
        take: 10,
      }),
    ]);

    return {
      taskId,
      links: links.map(serializeTaskLink),
      diffJobs: diffJobs.map(serializeDiffJob),
    };
  }

  async processBoardDiffJobs(actor: AuthenticatedActor, boardId: string) {
    await this.policy.requireBoardAccess(actor, boardId, "task:write");
    return this.diffQueue.processPendingJobs(boardId);
  }

  /**
   * Handles incoming GitHub App webhooks:
   * 1. Validates required headers and repo-to-board + installation mapping.
   * 2. Verifies raw-body HMAC-SHA256 signature (`X-Hub-Signature-256`) using timingSafeEqual.
   * 3. Deduplicates delivery IDs atomically via `GitHubWebhookDelivery`.
   * 4. Links PRs/commits/checks by explicit `taskKey`, optionally moves ready PRs to REVIEW
   *    (never DONE), and enqueues expensive PR diff summarization off the request path.
   */
  async handleWebhook(params: {
    deliveryId: string | undefined;
    eventName: string | undefined;
    signature256: string | undefined;
    rawBody: Buffer | undefined;
    payload: Record<string, unknown>;
  }): Promise<{
    status: "processed" | "duplicate" | "ignored";
    deliveryId: string;
    boardId?: string;
    linkedTaskKeys?: string[];
    movedToReviewTaskIds?: string[];
    queuedDiffJobIds?: string[];
  }> {
    const deliveryId = params.deliveryId?.trim();
    const eventName = params.eventName?.trim();
    if (!deliveryId || !eventName) {
      throw new BadRequestException(
        "Missing required X-GitHub-Delivery or X-GitHub-Event header.",
      );
    }

    const repoObj = params.payload.repository as
      | { id?: number | string; full_name?: string }
      | undefined;
    const installObj = params.payload.installation as
      | { id?: number | string }
      | undefined;
    const repositoryId =
      repoObj?.id !== undefined && repoObj?.id !== null
        ? String(repoObj.id)
        : null;
    const installationId =
      installObj?.id !== undefined && installObj?.id !== null
        ? String(installObj.id)
        : null;

    if (!repositoryId) {
      throw new BadRequestException(
        "Webhook payload is missing repository.id for repo-to-board mapping.",
      );
    }

    const repoLink = await this.prisma.gitHubRepoLink.findUnique({
      where: { repositoryId },
      include: {
        board: {
          select: { id: true, workspaceId: true, keyPrefix: true, name: true },
        },
      },
    });

    if (!repoLink) {
      throw new NotFoundException(
        `No AgentLane board is linked to GitHub repository ID "${repositoryId}".`,
      );
    }

    if (installationId && installationId !== repoLink.installationId) {
      throw new ForbiddenException(
        "GitHub App installation ID does not match this board's linked repository.",
      );
    }

    // Raw-body HMAC-SHA256 verification against board's webhook secret (or global env fallback)
    const secretsToCheck = [repoLink.webhookSecret];
    if (process.env.GITHUB_WEBHOOK_SECRET?.trim()) {
      secretsToCheck.push(process.env.GITHUB_WEBHOOK_SECRET.trim());
    }
    const signatureValid = secretsToCheck.some((secret) =>
      verifyGitHubSignature256(params.rawBody, params.signature256, secret),
    );
    if (!signatureValid) {
      throw new UnauthorizedException(
        "Invalid or missing X-Hub-Signature-256 HMAC signature.",
      );
    }

    // Atomic delivery deduplication via unique deliveryId
    try {
      await this.prisma.gitHubWebhookDelivery.create({
        data: {
          deliveryId,
          eventName,
          repositoryId,
          installationId: installationId ?? repoLink.installationId,
          workspaceId: repoLink.workspaceId,
          boardId: repoLink.boardId,
          status: "processing",
          resultSummary: {},
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        return {
          status: "duplicate",
          deliveryId,
          boardId: repoLink.boardId,
        };
      }
      throw err;
    }

    try {
      const linkedTaskKeys = new Set<string>();
      const movedToReviewTaskIds: string[] = [];
      const queuedDiffJobIds: string[] = [];

      if (eventName === "ping") {
        await this.markDelivery(deliveryId, "processed", { ping: true });
        return { status: "processed", deliveryId, boardId: repoLink.boardId };
      }

      // Include the board's current keyPrefix plus any distinct historical
      // prefixes still present on non-archived tasks so deduplicated boards
      // continue resolving legacy GitHub references cleanly.
      const matchablePrefixes = await this.getBoardMatchablePrefixes(
        repoLink.boardId,
        repoLink.board.keyPrefix,
      );

      if (eventName === "pull_request") {
        const action = String(params.payload.action ?? "");
        const pr = params.payload.pull_request as
          | {
              number?: number;
              title?: string;
              body?: string | null;
              html_url?: string;
              state?: string;
              draft?: boolean;
              merged?: boolean;
              head?: { sha?: string; ref?: string };
              user?: { login?: string };
              files?: unknown[];
            }
          | undefined;

        if (!pr || typeof pr.number !== "number") {
          await this.markDelivery(deliveryId, "ignored", {
            reason: "Missing pull_request payload",
          });
          return { status: "ignored", deliveryId, boardId: repoLink.boardId };
        }

        const keys = extractTaskKeys(
          [pr.title, pr.head?.ref, pr.body],
          matchablePrefixes,
        );
        const tasks = await this.findTasksByKeys(repoLink.boardId, keys);

        const prState = pr.merged
          ? "merged"
          : pr.draft
            ? "draft"
            : pr.state === "closed"
              ? "closed"
              : "open";
        const headSha = pr.head?.sha ?? null;
        const branch = pr.head?.ref ?? null;
        const url =
          pr.html_url ??
          `https://github.com/${repoLink.fullName}/pull/${pr.number}`;

        const parsedFilesResult = githubDiffFileInputSchema
          .array()
          .safeParse(pr.files ?? params.payload.files ?? []);
        const diffFiles: GitHubDiffFileInput[] = parsedFilesResult.success
          ? parsedFilesResult.data
          : [];

        const shouldAutoReview =
          repoLink.autoMoveToReview &&
          prState === "open" &&
          !pr.draft &&
          ["opened", "ready_for_review", "reopened", "synchronize"].includes(
            action,
          );

        for (const task of tasks) {
          linkedTaskKeys.add(task.taskKey);
          await this.prisma.gitHubTaskLink.upsert({
            where: {
              taskId_kind_externalId: {
                taskId: task.id,
                kind: GitHubLinkKind.PULL_REQUEST,
                externalId: `pr:${pr.number}`,
              },
            },
            create: {
              workspaceId: repoLink.workspaceId,
              boardId: repoLink.boardId,
              taskId: task.id,
              kind: GitHubLinkKind.PULL_REQUEST,
              externalId: `pr:${pr.number}`,
              number: pr.number,
              title: pr.title ?? `PR #${pr.number}`,
              url,
              state: prState,
              headSha,
              branch,
              authorLogin: pr.user?.login ?? null,
              metadata: { action, merged: Boolean(pr.merged) },
            },
            update: {
              title: pr.title ?? `PR #${pr.number}`,
              url,
              state: prState,
              headSha,
              branch,
              authorLogin: pr.user?.login ?? null,
              metadata: { action, merged: Boolean(pr.merged) },
            },
          });

          if (shouldAutoReview) {
            const moved = await this.moveTaskToReviewIfEligible(
              repoLink.workspaceId,
              repoLink.boardId,
              task.id,
              `PR #${pr.number} (${pr.title ?? "ready for review"})`,
            );
            if (moved) movedToReviewTaskIds.push(task.id);
          }

          // Human-review boundary: merged PRs record an audit comment, NEVER auto-move to DONE
          if (prState === "merged" && action === "closed") {
            await this.prisma.taskComment.create({
              data: {
                boardId: repoLink.boardId,
                taskId: task.id,
                authorType: ActorType.SYSTEM,
                authorLabel: "GitHub App",
                body: `PR #${pr.number} merged (${headSha ? headSha.slice(0, 12) : "unknown SHA"}). Human reviewer sign-off is still required to move ${task.taskKey} to Done.`,
                metadata: { kind: "github_pr_merged", prNumber: pr.number, headSha },
              },
            });
          }

          // Enqueue expensive PR diff summarization off the webhook request path
          if (
            repoLink.summarizeDiffs &&
            diffFiles.length > 0 &&
            headSha &&
            ["opened", "synchronize", "ready_for_review"].includes(action)
          ) {
            const job = await this.diffQueue.enqueueDiffJob({
              workspaceId: repoLink.workspaceId,
              boardId: repoLink.boardId,
              taskId: task.id,
              prNumber: pr.number,
              commitSha: headSha,
              files: diffFiles,
            });
            queuedDiffJobIds.push(job.id);
          }
        }
      } else if (eventName === "push") {
        const ref = String(params.payload.ref ?? "");
        const branch = ref.replace(/^refs\/heads\//, "") || null;
        const commits = Array.isArray(params.payload.commits)
          ? (params.payload.commits as Array<{
              id?: string;
              message?: string;
              url?: string;
              author?: { username?: string; name?: string };
            }>)
          : [];

        for (const commit of commits) {
          if (!commit.id) continue;
          const keys = extractTaskKeys(
            [commit.message, branch],
            matchablePrefixes,
          );
          if (keys.length === 0) continue;
          const tasks = await this.findTasksByKeys(repoLink.boardId, keys);
          const firstLine = (commit.message ?? commit.id).split(/\r?\n/)[0].trim();
          const url =
            commit.url ??
            `https://github.com/${repoLink.fullName}/commit/${commit.id}`;

          for (const task of tasks) {
            linkedTaskKeys.add(task.taskKey);
            await this.prisma.gitHubTaskLink.upsert({
              where: {
                taskId_kind_externalId: {
                  taskId: task.id,
                  kind: GitHubLinkKind.COMMIT,
                  externalId: `commit:${commit.id}`,
                },
              },
              create: {
                workspaceId: repoLink.workspaceId,
                boardId: repoLink.boardId,
                taskId: task.id,
                kind: GitHubLinkKind.COMMIT,
                externalId: `commit:${commit.id}`,
                title: firstLine.slice(0, 200),
                url,
                state: "pushed",
                headSha: commit.id,
                branch,
                authorLogin: commit.author?.username ?? commit.author?.name ?? null,
              },
              update: {
                title: firstLine.slice(0, 200),
                url,
                state: "pushed",
                branch,
              },
            });
          }
        }
      } else if (eventName === "check_run" || eventName === "check_suite") {
        const check = (params.payload.check_run ??
          params.payload.check_suite) as
          | {
              id?: number | string;
              name?: string;
              status?: string;
              conclusion?: string | null;
              html_url?: string;
              head_sha?: string;
              head_branch?: string;
              output?: { title?: string; summary?: string };
              pull_requests?: Array<{
                number?: number;
                head?: { ref?: string };
              }>;
            }
          | undefined;

        if (check) {
          const prRefs = (check.pull_requests ?? []).map((p) => p.head?.ref);
          const keys = extractTaskKeys(
            [check.head_branch, check.output?.title, check.name, ...prRefs],
            matchablePrefixes,
          );
          const tasksByKey = await this.findTasksByKeys(repoLink.boardId, keys);

          // Also match tasks already linked to the check's head_sha or pull_request number
          const prNumbers = (check.pull_requests ?? [])
            .map((p) => p.number)
            .filter((n): n is number => typeof n === "number");
          const linkedByPrOrSha =
            prNumbers.length > 0 || check.head_sha
              ? await this.prisma.gitHubTaskLink.findMany({
                  where: {
                    boardId: repoLink.boardId,
                    OR: [
                      ...(prNumbers.length > 0
                        ? [
                            {
                              kind: GitHubLinkKind.PULL_REQUEST,
                              number: { in: prNumbers },
                            },
                          ]
                        : []),
                      ...(check.head_sha ? [{ headSha: check.head_sha }] : []),
                    ],
                  },
                  include: { task: { select: { id: true, taskKey: true } } },
                })
              : [];

          const taskMap = new Map<string, { id: string; taskKey: string }>();
          for (const t of tasksByKey) taskMap.set(t.id, t);
          for (const link of linkedByPrOrSha) {
            taskMap.set(link.task.id, link.task);
          }

          const checkName = check.name ?? eventName;
          const externalId = `check:${checkName}`;
          const state = check.conclusion ?? check.status ?? "queued";
          const url =
            check.html_url ??
            `https://github.com/${repoLink.fullName}/commits/${check.head_sha ?? ""}`;

          for (const task of taskMap.values()) {
            linkedTaskKeys.add(task.taskKey);
            await this.prisma.gitHubTaskLink.upsert({
              where: {
                taskId_kind_externalId: {
                  taskId: task.id,
                  kind: GitHubLinkKind.CHECK_RUN,
                  externalId,
                },
              },
              create: {
                workspaceId: repoLink.workspaceId,
                boardId: repoLink.boardId,
                taskId: task.id,
                kind: GitHubLinkKind.CHECK_RUN,
                externalId,
                title: checkName,
                url,
                state,
                headSha: check.head_sha ?? null,
                branch: check.head_branch ?? null,
                checkConclusion: check.conclusion ?? null,
              },
              update: {
                url,
                state,
                headSha: check.head_sha ?? null,
                branch: check.head_branch ?? null,
                checkConclusion: check.conclusion ?? null,
              },
            });

            if (
              repoLink.autoMoveToReview &&
              check.conclusion === "success" &&
              prNumbers.length > 0
            ) {
              const openReadyPr = await this.prisma.gitHubTaskLink.findFirst({
                where: {
                  taskId: task.id,
                  kind: GitHubLinkKind.PULL_REQUEST,
                  number: { in: prNumbers },
                  state: "open",
                },
              });
              if (openReadyPr) {
                const moved = await this.moveTaskToReviewIfEligible(
                  repoLink.workspaceId,
                  repoLink.boardId,
                  task.id,
                  `CI check "${checkName}" succeeded for PR #${openReadyPr.number}`,
                );
                if (moved) movedToReviewTaskIds.push(task.id);
              }
            }
          }
        }
      }

      const summary = {
        linkedTaskKeys: Array.from(linkedTaskKeys),
        movedToReviewTaskIds,
        queuedDiffJobIds,
      };
      await this.markDelivery(deliveryId, "processed", summary);

      return {
        status: "processed",
        deliveryId,
        boardId: repoLink.boardId,
        ...summary,
      };
    } catch (err) {
      await this.markDelivery(deliveryId, "failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  }

  private async markDelivery(
    deliveryId: string,
    status: string,
    resultSummary: Record<string, unknown>,
  ) {
    await this.prisma.gitHubWebhookDelivery.update({
      where: { deliveryId },
      data: {
        status,
        resultSummary: resultSummary as Prisma.InputJsonValue,
        processedAt: new Date(),
      },
    });
  }

  async getBoardMatchablePrefixes(
    boardId: string,
    currentKeyPrefix: string | null | undefined,
  ): Promise<string[]> {
    const prefixes = new Set<string>();
    const normalizedCurrent =
      typeof currentKeyPrefix === "string"
        ? normalizeKeyPrefix(currentKeyPrefix)
        : "";
    if (normalizedCurrent && isValidKeyPrefix(normalizedCurrent)) {
      prefixes.add(normalizedCurrent);
    }

    const rows = await this.prisma.$queryRaw<Array<{ prefix: string | null }>>`
      SELECT DISTINCT UPPER(SPLIT_PART("taskKey", '-', 1)) AS prefix
      FROM "Task"
      WHERE "boardId" = ${boardId}
        AND "archivedAt" IS NULL
        AND "taskKey" ~* '^[A-Z0-9]{1,12}-[1-9][0-9]*$'
    `;
    for (const row of rows) {
      if (typeof row.prefix === "string") {
        const normalized = normalizeKeyPrefix(row.prefix);
        if (isValidKeyPrefix(normalized)) {
          prefixes.add(normalized);
        }
      }
    }
    return Array.from(prefixes);
  }

  private async findTasksByKeys(
    boardId: string,
    keys: string[],
  ): Promise<Array<{ id: string; taskKey: string }>> {
    if (keys.length === 0) return [];
    return this.prisma.task.findMany({
      where: {
        boardId,
        archivedAt: null,
        taskKey: { in: keys },
      },
      select: { id: true, taskKey: true },
    });
  }

  /**
   * Moves an eligible non-Done, non-Review task into the board's REVIEW column
   * (auto-creating a Review column if absent). Strictly never moves any task into DONE.
   */
  private async moveTaskToReviewIfEligible(
    workspaceId: string,
    boardId: string,
    taskId: string,
    reason: string,
  ): Promise<boolean> {
    const txResult = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findUnique({
        where: { id: taskId },
        include: { column: true },
      });
      if (!task || task.boardId !== boardId || task.archivedAt) {
        return null;
      }
      if (
        task.column.category === PrismaWorkflowCategory.REVIEW ||
        task.column.category === PrismaWorkflowCategory.DONE
      ) {
        return null;
      }

      const columns = await tx.column.findMany({
        where: { boardId },
        orderBy: { position: "asc" },
      });
      let reviewCol = columns.find(
        (c) => c.category === PrismaWorkflowCategory.REVIEW,
      );
      if (!reviewCol) {
        const doneIdx = columns.findIndex(
          (c) => c.category === PrismaWorkflowCategory.DONE,
        );
        const insertPos = doneIdx >= 0 ? doneIdx : columns.length;
        if (doneIdx >= 0) {
          await tx.column.updateMany({
            where: { boardId, position: { gte: insertPos } },
            data: { position: { increment: 1 } },
          });
        }
        reviewCol = await tx.column.create({
          data: {
            boardId,
            name: "Review",
            normalizedName: normalizeColumnKey("Review"),
            category: PrismaWorkflowCategory.REVIEW,
            position: insertPos,
          },
        });
      }

      const targetCount = await tx.task.count({
        where: { columnId: reviewCol.id, archivedAt: null },
      });
      const sourceColId = task.columnId;

      await tx.task.update({
        where: { id: task.id },
        data: {
          columnId: reviewCol.id,
          position: targetCount,
        },
      });

      // Compact source column positions
      const remaining = await tx.task.findMany({
        where: { columnId: sourceColId, archivedAt: null },
        orderBy: { position: "asc" },
        select: { id: true, position: true },
      });
      for (let i = 0; i < remaining.length; i++) {
        if (remaining[i].position !== i) {
          await tx.task.update({
            where: { id: remaining[i].id },
            data: { position: i },
          });
        }
      }

      const updatedBoard = await tx.board.update({
        where: { id: boardId },
        data: { revision: { increment: 1 } },
        include: boardInclude,
      });

      const event = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor: GITHUB_SYSTEM_ACTOR,
        entityType: "task",
        entityId: task.id,
        action: "task.moved",
        changes: {
          fromColumnId: sourceColId,
          toColumnId: reviewCol.id,
          reason,
        },
      });

      return {
        board: serializeBoard(updatedBoard),
        event,
      };
    });

    if (!txResult) return false;

    this.realtime.emitBoardEvent({
      activityEvent: txResult.event,
      workspaceId,
      boardId,
      boardRevision: txResult.board.revision,
      board: txResult.board,
    });
    return true;
  }
}
