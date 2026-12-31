import { Injectable, Logger } from "@nestjs/common";
import {
  ActorType,
  GitHubDiffJobStatus,
  type GitHubDiffJob,
  type Prisma,
} from "@prisma/client";
import {
  githubDiffFileInputSchema,
  type DiffCriterionAssessmentDto,
  type GitHubDiffFileInput,
  type GitHubDiffJobDto,
  type GitHubDiffJobStatusDto,
} from "../../../shared/contracts";
import { summarizeDiffAgainstCriteria } from "../../../shared/github-utils";
import { ActivityService } from "../activity/activity.service";
import type { AuthenticatedActor } from "../auth/policies";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";

const GITHUB_SYSTEM_ACTOR: AuthenticatedActor = {
  id: "system:github-app",
  email: "github-app@folio.local",
  name: "GitHub App",
  actorType: ActorType.SYSTEM,
};

function fromDiffJobStatus(status: GitHubDiffJobStatus): GitHubDiffJobStatusDto {
  switch (status) {
    case GitHubDiffJobStatus.PROCESSING:
      return "processing";
    case GitHubDiffJobStatus.COMPLETED:
      return "completed";
    case GitHubDiffJobStatus.FAILED:
      return "failed";
    default:
      return "queued";
  }
}

export function serializeDiffJob(row: GitHubDiffJob): GitHubDiffJobDto {
  return {
    id: row.id,
    boardId: row.boardId,
    taskId: row.taskId,
    prNumber: row.prNumber,
    commitSha: row.commitSha,
    status: fromDiffJobStatus(row.status),
    summary: row.summary,
    criteriaChecklist:
      (row.criteriaChecklist as unknown as DiffCriterionAssessmentDto[]) ?? [],
    omittedFiles: row.omittedFiles,
    omissionReason: row.omissionReason,
    errorMessage: row.errorMessage,
    queuedAt: row.queuedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

/**
 * Durable async queue for expensive PR diff-vs-acceptance-criteria summarization.
 * Jobs are persisted in PostgreSQL (`GitHubDiffJob`) during webhook ingestion and
 * processed asynchronously off the webhook HTTP response path.
 */
@Injectable()
export class DiffQueueService {
  private readonly logger = new Logger(DiffQueueService.name);
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
  ) {}

  async enqueueDiffJob(params: {
    workspaceId: string;
    boardId: string;
    taskId: string;
    prNumber: number;
    commitSha: string;
    files: GitHubDiffFileInput[];
    autoSchedule?: boolean;
  }): Promise<GitHubDiffJobDto> {
    const job = await this.prisma.gitHubDiffJob.create({
      data: {
        workspaceId: params.workspaceId,
        boardId: params.boardId,
        taskId: params.taskId,
        prNumber: params.prNumber,
        commitSha: params.commitSha,
        status: GitHubDiffJobStatus.QUEUED,
        files: params.files as unknown as Prisma.InputJsonValue,
      },
    });

    if (params.autoSchedule !== false) {
      setImmediate(() => {
        void this.processJob(job.id).catch((err) => {
          this.logger.error(
            `Async GitHub diff job ${job.id} failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      });
    }

    return serializeDiffJob(job);
  }

  async processJob(jobId: string): Promise<GitHubDiffJobDto | null> {
    if (this.inFlight.has(jobId)) return null;
    this.inFlight.add(jobId);

    try {
      const claimed = await this.prisma.gitHubDiffJob.updateMany({
        where: { id: jobId, status: GitHubDiffJobStatus.QUEUED },
        data: { status: GitHubDiffJobStatus.PROCESSING },
      });
      if (claimed.count === 0) {
        const current = await this.prisma.gitHubDiffJob.findUnique({
          where: { id: jobId },
        });
        return current ? serializeDiffJob(current) : null;
      }

      const job = await this.prisma.gitHubDiffJob.findUnique({
        where: { id: jobId },
        include: {
          task: {
            select: {
              id: true,
              taskKey: true,
              title: true,
              acceptanceCriteria: true,
              boardId: true,
            },
          },
        },
      });
      if (!job || !job.task) {
        return null;
      }

      const parsedFiles = githubDiffFileInputSchema
        .array()
        .safeParse(job.files);
      const files = parsedFiles.success ? parsedFiles.data : [];

      const result = summarizeDiffAgainstCriteria({
        prNumber: job.prNumber,
        commitSha: job.commitSha,
        taskKey: job.task.taskKey,
        taskTitle: job.task.title,
        acceptanceCriteria: job.task.acceptanceCriteria,
        files,
      });

      const txResult = await this.prisma.$transaction(async (tx) => {
        const completed = await tx.gitHubDiffJob.update({
          where: { id: job.id },
          data: {
            status: GitHubDiffJobStatus.COMPLETED,
            summary: result.summary,
            criteriaChecklist:
              result.criteriaChecklist as unknown as Prisma.InputJsonValue,
            omittedFiles: result.omittedFiles,
            omissionReason: result.omissionReason,
            completedAt: new Date(),
          },
        });

        const comment = await tx.taskComment.create({
          data: {
            boardId: job.boardId,
            taskId: job.taskId,
            authorUserId: null,
            authorType: ActorType.SYSTEM,
            authorLabel: "GitHub App",
            body: result.summary,
            metadata: {
              kind: "github_diff_summary",
              prNumber: job.prNumber,
              commitSha: job.commitSha,
              omittedFiles: result.omittedFiles,
              omissionReason: result.omissionReason,
            } as Prisma.InputJsonValue,
          },
        });

        const event = await this.activity.record(tx, {
          workspaceId: job.workspaceId,
          boardId: job.boardId,
          taskId: job.taskId,
          actor: GITHUB_SYSTEM_ACTOR,
          entityType: "comment",
          entityId: comment.id,
          action: "github.diff_summarized",
          changes: {
            prNumber: job.prNumber,
            commitSha: job.commitSha,
            omittedFileCount: result.omittedFiles.length,
          },
        });

        return { completed, comment, event };
      });

      this.realtime.emitBoardEvent({
        activityEvent: txResult.event,
        workspaceId: job.workspaceId,
        boardId: job.boardId,
        boardRevision: null,
        comment: {
          id: txResult.comment.id,
          boardId: txResult.comment.boardId,
          taskId: txResult.comment.taskId,
          authorUserId: txResult.comment.authorUserId,
          authorType: "system",
          authorLabel: txResult.comment.authorLabel,
          body: txResult.comment.body,
          metadata:
            (txResult.comment.metadata as Record<string, unknown> | null) ??
            null,
          createdAt: txResult.comment.createdAt.toISOString(),
        },
      });

      return serializeDiffJob(txResult.completed);
    } catch (err) {
      await this.prisma.gitHubDiffJob
        .update({
          where: { id: jobId },
          data: {
            status: GitHubDiffJobStatus.FAILED,
            errorMessage: err instanceof Error ? err.message : String(err),
            completedAt: new Date(),
          },
        })
        .catch(() => {});
      throw err;
    } finally {
      this.inFlight.delete(jobId);
    }
  }

  async processPendingJobs(boardId?: string): Promise<GitHubDiffJobDto[]> {
    const queued = await this.prisma.gitHubDiffJob.findMany({
      where: {
        status: GitHubDiffJobStatus.QUEUED,
        ...(boardId ? { boardId } : {}),
      },
      orderBy: { queuedAt: "asc" },
      take: 25,
      select: { id: true },
    });

    const results: GitHubDiffJobDto[] = [];
    for (const item of queued) {
      const processed = await this.processJob(item.id);
      if (processed) results.push(processed);
    }
    return results;
  }
}
