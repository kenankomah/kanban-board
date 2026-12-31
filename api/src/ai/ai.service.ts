import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  GatewayTimeoutException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  computeBriefCoverage,
  detectPossibleDuplicates,
  parseMarkdownBrief,
  validateBriefDraft,
} from "../../../shared/brief-validation";
import {
  detectPromptInjection,
  redactSecrets,
} from "../../../shared/security-redaction";
import {
  briefProposalModelOutputSchema,
  normalizeColumnKey,
  refineTaskProposalSchema,
  type AiRunDto,
  type AiRunsListResponse,
  type BriefProposalInput,
  type BriefProposalResponse,
  type CommitBriefBoardInput,
  type CommitBriefBoardResponse,
  type RefineTaskInput,
  type RefineTaskResponse,
  type ValidateBriefDraftInput,
  type ValidateBriefDraftResponse,
  type WorkflowCategory,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  type AuthenticatedActor,
} from "../auth/policies";
import {
  boardInclude,
  deriveKeyPrefix,
  isBoardKeyPrefixUniqueError,
  loadBoardOrThrow,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  serializeBoard,
  toPrismaCategory,
} from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import {
  AI_MODEL_PROVIDER,
  AiProviderError,
  type AiModelProvider,
} from "./ai-provider.interface";
import type { BriefStubContext, RefineStubContext } from "./stub-ai.provider";

const REFINE_PROMPT_VERSION = "refine-v1";
const BRIEF_PROMPT_VERSION = "brief-v1";

function positiveIntEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
    @Inject(AI_MODEL_PROVIDER)
    private readonly provider: AiModelProvider,
  ) {}

  private getTimeoutMs(): number {
    return positiveIntEnv("AI_TIMEOUT_MS", 25_000);
  }

  private getMaxRetries(): number {
    const raw = Number(process.env.AI_MAX_RETRIES);
    return Number.isFinite(raw) && raw >= 0 && raw <= 5 ? Math.floor(raw) : 2;
  }

  private getMaxRunsPerHour(): number {
    return positiveIntEnv("AI_MAX_RUNS_PER_USER_PER_HOUR", 60);
  }

  private getMaxWorkspaceRunsPerHour(): number {
    return positiveIntEnv("AI_MAX_RUNS_PER_WORKSPACE_PER_HOUR", 250);
  }

  private getMaxDailyWorkspaceCostUsd(): number {
    const raw = Number(process.env.AI_MAX_DAILY_COST_USD);
    return Number.isFinite(raw) && raw > 0 ? raw : 5;
  }

  private async enforceUsageCap(
    actor: AuthenticatedActor,
    workspaceId: string,
  ): Promise<void> {
    const maxRuns = this.getMaxRunsPerHour();
    const maxWorkspaceRuns = this.getMaxWorkspaceRunsPerHour();
    const maxDailyCostUsd = this.getMaxDailyWorkspaceCostUsd();
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [recentUserCount, recentWorkspaceCount, dailySpend] =
      await Promise.all([
        this.prisma.aiRun.count({
          where: {
            actorUserId: actor.id,
            createdAt: { gte: oneHourAgo },
          },
        }),
        this.prisma.aiRun.count({
          where: {
            workspaceId,
            createdAt: { gte: oneHourAgo },
          },
        }),
        this.prisma.aiRun.aggregate({
          where: {
            workspaceId,
            createdAt: { gte: oneDayAgo },
          },
          _sum: { estimatedCostUsd: true },
        }),
      ]);

    if (recentUserCount >= maxRuns) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: "Too Many Requests",
          message: `AI usage cap reached (${maxRuns} runs per hour). Please retry later.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (recentWorkspaceCount >= maxWorkspaceRuns) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: "Too Many Requests",
          message: `Workspace AI quota reached (${maxWorkspaceRuns} runs per hour). Please retry later.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const spentToday = dailySpend._sum.estimatedCostUsd ?? 0;
    if (spentToday >= maxDailyCostUsd) {
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: "Too Many Requests",
          message: `Workspace daily AI spend budget reached ($${maxDailyCostUsd.toFixed(2)} USD/24h). Please retry tomorrow or raise AI_MAX_DAILY_COST_USD.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async recordAiRun(params: {
    workspaceId: string;
    boardId?: string | null;
    taskId?: string | null;
    actorUserId?: string | null;
    operation: "refine_task" | "brief_proposal";
    provider: string;
    model: string;
    promptVersion: string;
    status: "succeeded" | "failed";
    latencyMs: number;
    inputTokens?: number;
    outputTokens?: number;
    estimatedCostUsd?: number;
    metrics: Record<string, unknown>;
  }): Promise<void> {
    await this.prisma.aiRun.create({
      data: {
        workspaceId: params.workspaceId,
        boardId: params.boardId ?? null,
        taskId: params.taskId ?? null,
        actorUserId: params.actorUserId ?? null,
        operation: params.operation,
        provider: params.provider,
        model: params.model,
        promptVersion: params.promptVersion,
        status: params.status,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        inputTokens: params.inputTokens ?? 0,
        outputTokens: params.outputTokens ?? 0,
        estimatedCostUsd: params.estimatedCostUsd ?? 0,
        metrics: params.metrics as Prisma.InputJsonValue,
      },
    });
  }

  private rethrowProviderError(error: unknown): never {
    if (error instanceof AiProviderError) {
      if (error.code === "timeout") {
        throw new GatewayTimeoutException(error.message);
      }
      if (error.code === "invalid_output") {
        throw new BadGatewayException(error.message);
      }
      throw new ServiceUnavailableException(error.message);
    }
    throw error;
  }

  async refineTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: RefineTaskInput,
  ): Promise<RefineTaskResponse> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:write",
    );

    await this.enforceUsageCap(actor, workspaceId);

    const task = await this.prisma.task.findFirst({
      where: { id: taskId, boardId, archivedAt: null },
      include: {
        board: { select: { name: true, revision: true } },
        column: { select: { name: true } },
        subtasks: { orderBy: { position: "asc" } },
      },
    });
    if (!task) {
      throw new NotFoundException(`Task "${taskId}" was not found.`);
    }

    const stubContext: RefineStubContext = {
      boardName: task.board.name,
      columnName: task.column.name,
      taskKey: task.taskKey,
      title: task.title,
      description: task.description,
      existingSubtasks: task.subtasks.map((s) => s.title),
      existingAcceptanceCriteria: task.acceptanceCriteria,
      instruction: input.instruction,
    };

    const systemPrompt = [
      "You refine software engineering Kanban tasks into clear, testable specifications.",
      "Return ONLY valid JSON matching: { description: string, subtasks: [{ title: string }], acceptanceCriteria: [string], rationale: string }.",
      "Do not invent unrelated scope. Keep subtasks concise and actionable, and acceptance criteria objectively verifiable.",
    ].join(" ");

    const sanitizedInstruction = input.instruction
      ? redactSecrets(input.instruction)
      : null;
    const injectionFlags = detectPromptInjection(
      `${task.title}\n${task.description}\n${sanitizedInstruction ?? ""}`,
    );

    const userPrompt = redactSecrets(
      JSON.stringify({
        boardName: task.board.name,
        columnName: task.column.name,
        taskKey: task.taskKey,
        title: task.title,
        description: task.description,
        existingSubtasks: task.subtasks.map((s) => ({
          title: s.title,
          isCompleted: s.isCompleted,
        })),
        existingAcceptanceCriteria: task.acceptanceCriteria,
        instruction: sanitizedInstruction,
      }),
    );

    try {
      const completion = await this.provider.generateStructured({
        operation: "refine_task",
        promptVersion: REFINE_PROMPT_VERSION,
        systemPrompt,
        userPrompt,
        schema: refineTaskProposalSchema,
        maxOutputTokens: positiveIntEnv("AI_MAX_OUTPUT_TOKENS", 1500),
        timeoutMs: this.getTimeoutMs(),
        maxRetries: this.getMaxRetries(),
        stubContext,
      });

      await this.recordAiRun({
        workspaceId,
        boardId,
        taskId: task.id,
        actorUserId: actor.id,
        operation: "refine_task",
        provider: completion.provider,
        model: completion.model,
        promptVersion: REFINE_PROMPT_VERSION,
        status: "succeeded",
        latencyMs: completion.latencyMs,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        estimatedCostUsd: completion.estimatedCostUsd,
        metrics: {
          attempts: completion.attempts,
          proposedSubtasksCount: completion.data.subtasks.length,
          proposedCriteriaCount: completion.data.acceptanceCriteria.length,
          promptInjectionFlags: injectionFlags,
        },
      });

      return {
        taskId: task.id,
        boardRevision: task.board.revision,
        original: {
          title: task.title,
          description: task.description,
          subtasks: task.subtasks.map((s) => ({
            id: s.id,
            title: s.title,
            isCompleted: s.isCompleted,
          })),
          acceptanceCriteria: task.acceptanceCriteria,
        },
        proposal: completion.data,
        usage: {
          provider: completion.provider,
          model: completion.model,
          promptVersion: REFINE_PROMPT_VERSION,
          latencyMs: completion.latencyMs,
          inputTokens: completion.inputTokens,
          outputTokens: completion.outputTokens,
          estimatedCostUsd: completion.estimatedCostUsd,
          attempts: completion.attempts,
        },
      };
    } catch (error) {
      await this.recordAiRun({
        workspaceId,
        boardId,
        taskId: task.id,
        actorUserId: actor.id,
        operation: "refine_task",
        provider: this.provider.providerName,
        model: this.provider.modelName,
        promptVersion: REFINE_PROMPT_VERSION,
        status: "failed",
        latencyMs: error instanceof AiProviderError ? error.latencyMs : 0,
        metrics: {
          code: error instanceof AiProviderError ? error.code : "unknown",
          attempts: error instanceof AiProviderError ? error.attempts : 1,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      });
      this.rethrowProviderError(error);
    }
  }

  async proposeBoardFromBrief(
    actor: AuthenticatedActor,
    input: BriefProposalInput,
  ): Promise<BriefProposalResponse> {
    const workspaceId =
      input.workspaceId ??
      (await this.policy.resolveDefaultWorkspaceId(actor));
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "board:create",
    );

    await this.enforceUsageCap(actor, workspaceId);

    const parsed = parseMarkdownBrief(input.markdown);
    if (parsed.sections.length === 0) {
      throw new BadRequestException(
        "Brief markdown must contain at least one section with content.",
      );
    }

    let existingTasks: Array<{ key: string; title: string }> = [];
    if (input.existingBoardId) {
      await this.policy.requireBoardAccess(
        actor,
        input.existingBoardId,
        "board:read",
      );
      const rows = await this.prisma.task.findMany({
        where: { boardId: input.existingBoardId, archivedAt: null },
        select: { taskKey: true, title: true },
      });
      existingTasks = rows.map((r) => ({ key: r.taskKey, title: r.title }));
    }

    const boardName = input.boardName?.trim() || parsed.suggestedBoardName;
    const stubContext: BriefStubContext = {
      boardName,
      sections: parsed.sections,
    };

    const systemPrompt = [
      "You convert a Markdown project brief into a structured Kanban board proposal.",
      "Every task must have a unique draftId (e.g. draft-1), grounded sourceIds from the provided sections, optional dependsOn draftIds, subtasks, acceptanceCriteria, and inferred=true only if not explicitly stated in the brief.",
      "Return ONLY valid JSON matching { boardName, columns: [{ name, category }], tasks: [{ draftId, title, description, columnCategory, subtasks: [{ title }], acceptanceCriteria: [string], sourceIds: [string], dependsOn: [string], inferred: boolean, possibleDuplicateOf: string|null }] }.",
    ].join(" ");

    const userPrompt = JSON.stringify({
      boardName,
      sections: parsed.sections,
      existingTaskTitles: existingTasks,
    });

    try {
      const completion = await this.provider.generateStructured({
        operation: "brief_proposal",
        promptVersion: BRIEF_PROMPT_VERSION,
        systemPrompt,
        userPrompt,
        schema: briefProposalModelOutputSchema,
        maxOutputTokens: positiveIntEnv("AI_MAX_OUTPUT_TOKENS", 2500),
        timeoutMs: this.getTimeoutMs(),
        maxRetries: this.getMaxRetries(),
        stubContext,
      });

      const tasksWithDuplicates = detectPossibleDuplicates(
        completion.data.tasks,
        existingTasks,
      );
      const validation = validateBriefDraft(
        tasksWithDuplicates,
        parsed.sections,
      );
      const coverage = computeBriefCoverage(
        tasksWithDuplicates,
        parsed.sections,
      );

      await this.recordAiRun({
        workspaceId,
        actorUserId: actor.id,
        operation: "brief_proposal",
        provider: completion.provider,
        model: completion.model,
        promptVersion: BRIEF_PROMPT_VERSION,
        status: "succeeded",
        latencyMs: completion.latencyMs,
        inputTokens: completion.inputTokens,
        outputTokens: completion.outputTokens,
        estimatedCostUsd: completion.estimatedCostUsd,
        metrics: {
          attempts: completion.attempts,
          valid: validation.valid,
          issueCount: validation.issues.length,
          ...coverage,
        },
      });

      return {
        boardName: input.boardName?.trim() || completion.data.boardName,
        columns: completion.data.columns,
        sections: parsed.sections,
        tasks: tasksWithDuplicates,
        validation,
        coverage,
        usage: {
          provider: completion.provider,
          model: completion.model,
          promptVersion: BRIEF_PROMPT_VERSION,
          latencyMs: completion.latencyMs,
          inputTokens: completion.inputTokens,
          outputTokens: completion.outputTokens,
          estimatedCostUsd: completion.estimatedCostUsd,
          attempts: completion.attempts,
        },
      };
    } catch (error) {
      await this.recordAiRun({
        workspaceId,
        actorUserId: actor.id,
        operation: "brief_proposal",
        provider: this.provider.providerName,
        model: this.provider.modelName,
        promptVersion: BRIEF_PROMPT_VERSION,
        status: "failed",
        latencyMs: error instanceof AiProviderError ? error.latencyMs : 0,
        metrics: {
          code: error instanceof AiProviderError ? error.code : "unknown",
          attempts: error instanceof AiProviderError ? error.attempts : 1,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      });
      this.rethrowProviderError(error);
    }
  }

  validateDraft(input: ValidateBriefDraftInput): ValidateBriefDraftResponse {
    const validation = validateBriefDraft(input.tasks, input.sections);
    const coverage = computeBriefCoverage(input.tasks, input.sections);
    return { validation, coverage };
  }

  async commitBriefBoard(
    actor: AuthenticatedActor,
    input: CommitBriefBoardInput,
  ): Promise<CommitBriefBoardResponse> {
    const workspaceId =
      input.workspaceId ??
      (await this.policy.resolveDefaultWorkspaceId(actor));
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "board:create",
    );

    const validation = validateBriefDraft(input.tasks, input.sections);
    if (!validation.valid) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: "Bad Request",
        message:
          "Cannot commit brief board until dependency and draft validation issues are resolved.",
        issues: validation.issues,
      });
    }

    const requestedPrefix = input.keyPrefix
      ? normalizeKeyPrefix(input.keyPrefix)
      : undefined;
    const maxAttempts = requestedPrefix ? 1 : 5;

    let committed:
      | {
          duplicate: boolean;
          board: ReturnType<typeof serializeBoard>;
          createdTaskCount: number;
          dependencyCount: number;
          activityEvent:
            | Awaited<ReturnType<ActivityService["record"]>>
            | undefined;
        }
      | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        committed = await this.prisma.$transaction(async (tx) => {
          const existingBatch = await tx.importBatch.findUnique({
            where: {
              workspaceId_idempotencyKey: {
                workspaceId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });

          if (existingBatch && existingBatch.createdBoardIds.length > 0) {
            const boardId = existingBatch.createdBoardIds[0];
            const board = await loadBoardOrThrow(tx, workspaceId, boardId);
            const createdTaskCount = board.columns.reduce(
              (sum, col) => sum + col.tasks.length,
              0,
            );
            const dependencyCount = await tx.taskDependency.count({
              where: { boardId },
            });
            return {
              duplicate: true,
              board,
              createdTaskCount,
              dependencyCount,
              activityEvent: undefined,
            };
          }

          const existingBoards = await tx.board.findMany({
            where: { workspaceId },
            select: { name: true, keyPrefix: true, position: true },
          });
          const existingNames = new Set(existingBoards.map((b) => b.name));
          const existingPrefixes = new Set(
            existingBoards.map((b) => normalizeKeyPrefix(b.keyPrefix)),
          );
          const baseName = input.boardName.trim();
          let name = baseName;
          if (existingNames.has(name)) {
            let copyNum = 1;
            do {
              name = `${baseName} (copy ${copyNum++})`;
            } while (existingNames.has(name));
          }
          const nextPosition =
            existingBoards.reduce((max, b) => Math.max(max, b.position), -1) +
            1;

          let keyPrefix: string;
          if (requestedPrefix) {
            if (existingPrefixes.has(requestedPrefix)) {
              throw new ConflictException(
                `Board prefix "${requestedPrefix}" is already in use in this workspace. Choose another prefix or leave it blank to auto-assign.`,
              );
            }
            keyPrefix = requestedPrefix;
          } else {
            keyPrefix = resolveUniqueKeyPrefix(
              deriveKeyPrefix(name),
              existingPrefixes,
            );
          }

          const createdBoard = await tx.board.create({
            data: {
              workspaceId,
              name,
              keyPrefix,
              position: nextPosition,
              revision: 1,
              nextTaskNumber: 1,
            },
          });

          const columnByCategory = new Map<WorkflowCategory, string>();
          let firstColumnId = "";
          for (let idx = 0; idx < input.columns.length; idx++) {
            const col = input.columns[idx];
            const createdCol = await tx.column.create({
              data: {
                boardId: createdBoard.id,
                name: col.name.trim(),
                normalizedName: normalizeColumnKey(col.name),
                category: toPrismaCategory(col.category),
                position: idx,
              },
            });
            if (!firstColumnId) firstColumnId = createdCol.id;
            if (!columnByCategory.has(col.category)) {
              columnByCategory.set(col.category, createdCol.id);
            }
          }

          const taskByDraftId = new Map(input.tasks.map((t) => [t.draftId, t]));
          const orderedDrafts = validation.topologicalOrder
            .map((id) => taskByDraftId.get(id))
            .filter((t): t is NonNullable<typeof t> => Boolean(t));

          const nextPosByColumn = new Map<string, number>();
          const draftToDbId = new Map<string, string>();
          let taskCounter = 1;

          for (const draft of orderedDrafts) {
            const columnId =
              columnByCategory.get(draft.columnCategory) ?? firstColumnId;
            const pos = nextPosByColumn.get(columnId) ?? 0;
            nextPosByColumn.set(columnId, pos + 1);
            const taskKey = `${keyPrefix}-${taskCounter++}`;

            const createdTask = await tx.task.create({
              data: {
                boardId: createdBoard.id,
                columnId,
                taskKey,
                title: draft.title.trim(),
                description: draft.description ?? "",
                acceptanceCriteria: draft.acceptanceCriteria.map((c) =>
                  c.trim(),
                ),
                position: pos,
                subtasks: {
                  create: draft.subtasks.map((sub, sIdx) => ({
                    title: sub.title.trim(),
                    isCompleted: false,
                    position: sIdx,
                  })),
                },
              },
              select: { id: true },
            });
            draftToDbId.set(draft.draftId, createdTask.id);
          }

          const dependencyRows: Array<{
            boardId: string;
            taskId: string;
            dependsOnTaskId: string;
          }> = [];
          for (const draft of orderedDrafts) {
            const taskId = draftToDbId.get(draft.draftId);
            if (!taskId) continue;
            const uniqueDeps = Array.from(new Set(draft.dependsOn));
            for (const depDraftId of uniqueDeps) {
              const dependsOnTaskId = draftToDbId.get(depDraftId);
              if (dependsOnTaskId && dependsOnTaskId !== taskId) {
                dependencyRows.push({
                  boardId: createdBoard.id,
                  taskId,
                  dependsOnTaskId,
                });
              }
            }
          }

          if (dependencyRows.length > 0) {
            await tx.taskDependency.createMany({ data: dependencyRows });
          }

          await tx.board.update({
            where: { id: createdBoard.id },
            data: { nextTaskNumber: taskCounter },
          });

          await tx.importBatch.create({
            data: {
              workspaceId,
              idempotencyKey: input.idempotencyKey,
              createdBoardIds: [createdBoard.id],
            },
          });

          const activityEvent = await this.activity.record(tx, {
            workspaceId,
            boardId: createdBoard.id,
            actor,
            entityType: "board",
            entityId: createdBoard.id,
            action: "board.created_from_brief",
            changes: {
              name,
              keyPrefix,
              taskCount: orderedDrafts.length,
              dependencyCount: dependencyRows.length,
              sectionCount: input.sections.length,
            },
          });

          const fullBoard = await tx.board.findUniqueOrThrow({
            where: { id: createdBoard.id },
            include: boardInclude,
          });

          return {
            duplicate: false,
            board: serializeBoard(fullBoard),
            createdTaskCount: orderedDrafts.length,
            dependencyCount: dependencyRows.length,
            activityEvent,
          };
        });
        break;
      } catch (error) {
        if (isBoardKeyPrefixUniqueError(error)) {
          if (requestedPrefix) {
            throw new ConflictException(
              `Board prefix "${requestedPrefix}" is already in use in this workspace. Choose another prefix or leave it blank to auto-assign.`,
            );
          }
          if (attempt < maxAttempts) {
            continue;
          }
        }
        throw error;
      }
    }

    if (!committed) {
      throw new ConflictException(
        "Could not allocate a unique board prefix. Please try again.",
      );
    }

    if (!committed.duplicate && committed.activityEvent) {
      this.realtime.emitBoardEvent({
        activityEvent: committed.activityEvent,
        workspaceId,
        boardId: committed.board.id,
        boardRevision: committed.board.revision,
        board: committed.board,
        notifyWorkspace: true,
      });
    }

    return {
      duplicate: committed.duplicate,
      board: committed.board,
      createdTaskCount: committed.createdTaskCount,
      dependencyCount: committed.dependencyCount,
    };
  }

  async listAiRuns(
    actor: AuthenticatedActor,
    workspaceId: string,
    limit = 30,
  ): Promise<AiRunsListResponse> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "activity:read",
    );
    const take = Math.min(Math.max(1, limit), 100);
    const rows = await this.prisma.aiRun.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take,
    });

    const runs: AiRunDto[] = rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      boardId: row.boardId,
      taskId: row.taskId,
      actorUserId: row.actorUserId,
      operation: row.operation,
      provider: row.provider,
      model: row.model,
      promptVersion: row.promptVersion,
      status: row.status,
      latencyMs: row.latencyMs,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      estimatedCostUsd: row.estimatedCostUsd,
      metrics:
        typeof row.metrics === "object" &&
        row.metrics !== null &&
        !Array.isArray(row.metrics)
          ? (row.metrics as Record<string, unknown>)
          : {},
      createdAt: row.createdAt.toISOString(),
    }));

    return { runs };
  }
}
