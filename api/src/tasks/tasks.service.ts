import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, WorkflowCategory } from "@prisma/client";
import {
  normalizeColumnKey,
  type AddTaskCommentInput,
  type BoardDto,
  type ClaimTaskInput,
  type ClaimTaskResponse,
  type CreateTaskInput,
  type MoveTaskInput,
  type NextTaskResponse,
  type SubmitForReviewInput,
  type SubmitForReviewResponse,
  type TaskCommentDto,
  type TaskDependenciesResponse,
  type TaskDependencySummaryDto,
  type TaskDetailDto,
  type ToggleSubtaskInput,
  type UpdateTaskInput,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  assertColumnTransitionAllowed,
  type AuthenticatedActor,
} from "../auth/policies";
import {
  fromPrismaActorType,
  fromPrismaCategory,
  fromPrismaPriority,
  loadBoardOrThrow,
  throwBoardRevisionConflict,
  toPrismaPriority,
} from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";

type DbClient = PrismaService | Prisma.TransactionClient;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
  ) {}

  private serializeComment(row: {
    id: string;
    boardId: string;
    taskId: string;
    authorUserId: string | null;
    authorType: Prisma.TaskCommentGetPayload<Record<string, never>>["authorType"];
    authorLabel: string;
    body: string;
    metadata: Prisma.JsonValue | null;
    createdAt: Date;
  }): TaskCommentDto {
    return {
      id: row.id,
      boardId: row.boardId,
      taskId: row.taskId,
      authorUserId: row.authorUserId,
      authorType: fromPrismaActorType(row.authorType),
      authorLabel: row.authorLabel,
      body: row.body,
      metadata:
        typeof row.metadata === "object" &&
        row.metadata !== null &&
        !Array.isArray(row.metadata)
          ? (row.metadata as Record<string, unknown>)
          : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async loadTaskDetail(
    db: DbClient,
    taskId: string,
  ): Promise<TaskDetailDto> {
    const task = await db.task.findFirst({
      where: { id: taskId, archivedAt: null },
      include: {
        board: { select: { id: true, name: true, revision: true } },
        column: { select: { id: true, name: true, category: true } },
        subtasks: { orderBy: { position: "asc" } },
        dependencies: {
          include: {
            dependsOnTask: {
              select: {
                id: true,
                taskKey: true,
                title: true,
                archivedAt: true,
                column: { select: { id: true, name: true, category: true } },
              },
            },
          },
        },
        comments: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!task) {
      throw new NotFoundException(`Task "${taskId}" was not found.`);
    }

    const dependencies: TaskDependencySummaryDto[] = task.dependencies
      .filter((edge) => edge.dependsOnTask.archivedAt === null)
      .map((edge) => ({
        id: edge.dependsOnTask.id,
        key: edge.dependsOnTask.taskKey,
        title: edge.dependsOnTask.title,
        columnId: edge.dependsOnTask.column.id,
        columnName: edge.dependsOnTask.column.name,
        columnCategory: fromPrismaCategory(edge.dependsOnTask.column.category),
        isDone: edge.dependsOnTask.column.category === WorkflowCategory.DONE,
      }));

    return {
      id: task.id,
      key: task.taskKey,
      title: task.title,
      description: task.description,
      priority: fromPrismaPriority(task.priority),
      assigneeType: task.assigneeType
        ? fromPrismaActorType(task.assigneeType)
        : null,
      assigneeId: task.assigneeId ?? null,
      assigneeLabel: task.assigneeLabel ?? null,
      claimedAt: task.claimedAt ? task.claimedAt.toISOString() : null,
      acceptanceCriteria: task.acceptanceCriteria,
      dependsOnTaskIds: dependencies.map((d) => d.id),
      subtasks: task.subtasks.map((s) => ({
        id: s.id,
        title: s.title,
        isCompleted: s.isCompleted,
      })),
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
      boardId: task.board.id,
      boardName: task.board.name,
      boardRevision: task.board.revision,
      columnId: task.column.id,
      columnName: task.column.name,
      columnCategory: fromPrismaCategory(task.column.category),
      isBlocked: dependencies.some((d) => !d.isDone),
      dependencies,
      comments: task.comments.map((c) => this.serializeComment(c)),
    };
  }

  async getTask(
    actor: AuthenticatedActor,
    taskId: string,
  ): Promise<TaskDetailDto> {
    await this.policy.requireTaskAccess(actor, taskId, "task:read");
    return this.loadTaskDetail(this.prisma, taskId);
  }

  async getTaskDependencies(
    actor: AuthenticatedActor,
    taskId: string,
  ): Promise<TaskDependenciesResponse> {
    await this.policy.requireTaskAccess(actor, taskId, "task:read");

    const task = await this.prisma.task.findFirst({
      where: { id: taskId, archivedAt: null },
      select: {
        id: true,
        taskKey: true,
        dependencies: {
          include: {
            dependsOnTask: {
              select: {
                id: true,
                taskKey: true,
                title: true,
                archivedAt: true,
                column: { select: { id: true, name: true, category: true } },
              },
            },
          },
        },
        dependents: {
          include: {
            task: {
              select: {
                id: true,
                taskKey: true,
                title: true,
                archivedAt: true,
                column: { select: { id: true, name: true, category: true } },
              },
            },
          },
        },
      },
    });
    if (!task) {
      throw new NotFoundException(`Task "${taskId}" was not found.`);
    }

    const dependencies: TaskDependencySummaryDto[] = task.dependencies
      .filter((edge) => edge.dependsOnTask.archivedAt === null)
      .map((edge) => ({
        id: edge.dependsOnTask.id,
        key: edge.dependsOnTask.taskKey,
        title: edge.dependsOnTask.title,
        columnId: edge.dependsOnTask.column.id,
        columnName: edge.dependsOnTask.column.name,
        columnCategory: fromPrismaCategory(edge.dependsOnTask.column.category),
        isDone: edge.dependsOnTask.column.category === WorkflowCategory.DONE,
      }));

    const dependents: TaskDependencySummaryDto[] = task.dependents
      .filter((edge) => edge.task.archivedAt === null)
      .map((edge) => ({
        id: edge.task.id,
        key: edge.task.taskKey,
        title: edge.task.title,
        columnId: edge.task.column.id,
        columnName: edge.task.column.name,
        columnCategory: fromPrismaCategory(edge.task.column.category),
        isDone: edge.task.column.category === WorkflowCategory.DONE,
      }));

    const blockedBy = dependencies.filter((d) => !d.isDone);

    return {
      taskId: task.id,
      taskKey: task.taskKey,
      isBlocked: blockedBy.length > 0,
      blockedBy,
      dependencies,
      dependents,
    };
  }

  /**
   * Deterministic SQL next-task selection:
   * - Priority: URGENT -> HIGH -> MEDIUM -> LOW
   * - Board order: column.position ASC, task.position ASC
   * - Tie-breaker: task.id ASC
   * Excludes archived, assigned, in-progress/review/done, and blocked tasks.
   */
  async getNextTask(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<NextTaskResponse> {
    await this.policy.requireBoardAccess(actor, boardId, "task:read");

    const board = await this.prisma.board.findUniqueOrThrow({
      where: { id: boardId },
      select: { id: true, revision: true },
    });

    const eligible = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT t."id"
        FROM "Task" t
        INNER JOIN "Column" c ON c."id" = t."columnId"
        WHERE t."boardId" = ${boardId}
          AND t."archivedAt" IS NULL
          AND t."assigneeId" IS NULL
          AND c."category" NOT IN ('IN_PROGRESS'::"WorkflowCategory", 'REVIEW'::"WorkflowCategory", 'DONE'::"WorkflowCategory")
          AND NOT EXISTS (
            SELECT 1
            FROM "TaskDependency" td
            INNER JOIN "Task" dep ON dep."id" = td."dependsOnTaskId"
            INNER JOIN "Column" dep_col ON dep_col."id" = dep."columnId"
            WHERE td."taskId" = t."id"
              AND dep."archivedAt" IS NULL
              AND dep_col."category" <> 'DONE'::"WorkflowCategory"
          )
        ORDER BY
          CASE t."priority"
            WHEN 'URGENT'::"TaskPriority" THEN 0
            WHEN 'HIGH'::"TaskPriority" THEN 1
            WHEN 'MEDIUM'::"TaskPriority" THEN 2
            ELSE 3
          END ASC,
          c."position" ASC,
          t."position" ASC,
          t."id" ASC
      `,
    );

    const nextId = eligible[0]?.id ?? null;
    const task = nextId ? await this.loadTaskDetail(this.prisma, nextId) : null;

    return {
      boardId: board.id,
      boardRevision: board.revision,
      eligibleCount: eligible.length,
      task,
    };
  }

  private async ensureWorkflowColumn(
    tx: Prisma.TransactionClient,
    boardId: string,
    category: WorkflowCategory,
    defaultName: string,
  ): Promise<{ id: string; name: string; category: WorkflowCategory }> {
    const existing = await tx.column.findFirst({
      where: { boardId, category },
      orderBy: { position: "asc" },
      select: { id: true, name: true, category: true },
    });
    if (existing) return existing;

    const allCols = await tx.column.findMany({
      where: { boardId },
      orderBy: { position: "asc" },
      select: { id: true, position: true, category: true, normalizedName: true },
    });

    const insertAt =
      allCols.findIndex((c) => c.category === WorkflowCategory.DONE) >= 0
        ? allCols.findIndex((c) => c.category === WorkflowCategory.DONE)
        : allCols.length;

    for (let i = allCols.length - 1; i >= insertAt; i--) {
      await tx.column.update({
        where: { id: allCols[i].id },
        data: { position: allCols[i].position + 1 },
      });
    }

    const usedNames = new Set(allCols.map((c) => c.normalizedName));
    let name = defaultName;
    let suffix = 2;
    while (usedNames.has(normalizeColumnKey(name))) {
      name = `${defaultName} ${suffix++}`;
    }

    return tx.column.create({
      data: {
        boardId,
        name,
        normalizedName: normalizeColumnKey(name),
        category,
        position: insertAt,
      },
      select: { id: true, name: true, category: true },
    });
  }

  /**
   * Atomic claim: acquires a PostgreSQL row lock on the board, re-verifies that
   * the task is unassigned, eligible, and unblocked, assigns it to the caller,
   * and moves it to IN_PROGRESS in one transaction.
   */
  async claimTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: ClaimTaskInput = {},
  ): Promise<ClaimTaskResponse> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:claim",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const boardWhere: Prisma.BoardWhereInput = {
        id: boardId,
        workspaceId,
        ...(input.expectedBoardRevision !== undefined
          ? { revision: input.expectedBoardRevision }
          : {}),
      };
      const locked = await tx.board.updateMany({
        where: boardWhere,
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        include: {
          column: { select: { id: true, name: true, category: true } },
          dependencies: {
            include: {
              dependsOnTask: {
                select: {
                  taskKey: true,
                  archivedAt: true,
                  column: { select: { category: true } },
                },
              },
            },
          },
        },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      if (task.assigneeId) {
        throw new ConflictException(
          `Task ${task.taskKey} is already claimed by ${task.assigneeLabel ?? task.assigneeId}.`,
        );
      }

      if (
        task.column.category === WorkflowCategory.IN_PROGRESS ||
        task.column.category === WorkflowCategory.REVIEW ||
        task.column.category === WorkflowCategory.DONE
      ) {
        throw new ConflictException(
          `Task ${task.taskKey} cannot be claimed from column "${task.column.name}".`,
        );
      }

      const blockers = task.dependencies
        .filter(
          (edge) =>
            edge.dependsOnTask.archivedAt === null &&
            edge.dependsOnTask.column.category !== WorkflowCategory.DONE,
        )
        .map((edge) => edge.dependsOnTask.taskKey);

      if (blockers.length > 0) {
        throw new ConflictException(
          `Task ${task.taskKey} is blocked by incomplete task(s): ${blockers.join(", ")}.`,
        );
      }

      const inProgressCol = await this.ensureWorkflowColumn(
        tx,
        boardId,
        WorkflowCategory.IN_PROGRESS,
        "Doing",
      );

      const posAgg = await tx.task.aggregate({
        where: { columnId: inProgressCol.id, archivedAt: null },
        _max: { position: true },
      });
      const nextPosition = (posAgg._max.position ?? -1) + 1;
      const assigneeLabel = input.agentName?.trim() || actor.name;

      await tx.task.update({
        where: { id: task.id },
        data: {
          assigneeType: actor.actorType,
          assigneeId: actor.agentTokenId ?? actor.id,
          assigneeLabel,
          claimedAt: new Date(),
          columnId: inProgressCol.id,
          position: nextPosition,
        },
      });

      if (task.columnId !== inProgressCol.id) {
        await this.compactColumn(tx, task.columnId);
      }

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.claimed",
        changes: {
          taskKey: task.taskKey,
          title: task.title,
          assigneeLabel,
          fromColumn: task.column.name,
          toColumn: inProgressCol.name,
        },
      });

      const [detail, board] = await Promise.all([
        this.loadTaskDetail(tx, task.id),
        loadBoardOrThrow(tx, workspaceId, boardId),
      ]);
      return { task: detail, board, activityEvent };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision ?? 0,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return { task: result!.task, board: result!.board };
  }

  async listComments(
    actor: AuthenticatedActor,
    taskId: string,
  ): Promise<TaskCommentDto[]> {
    await this.policy.requireTaskAccess(actor, taskId, "task:read");
    const rows = await this.prisma.taskComment.findMany({
      where: { taskId },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => this.serializeComment(row));
  }

  async addComment(
    actor: AuthenticatedActor,
    taskId: string,
    input: AddTaskCommentInput,
  ): Promise<TaskCommentDto> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:comment",
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        select: { id: true, taskKey: true },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      const comment = await tx.taskComment.create({
        data: {
          boardId,
          taskId: task.id,
          authorUserId: actor.id,
          authorType: actor.actorType,
          authorLabel: actor.name,
          body: input.body.trim(),
          metadata: (input.metadata ?? Prisma.JsonNull) as
            | Prisma.InputJsonValue
            | typeof Prisma.JsonNull,
        },
      });

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "comment",
        entityId: comment.id,
        action: "task.commented",
        changes: {
          taskKey: task.taskKey,
          excerpt: input.body.trim().slice(0, 140),
        },
      });

      const boardMeta = await tx.board.findUnique({
        where: { id: boardId },
        select: { revision: true },
      });

      return {
        comment: this.serializeComment(comment),
        activityEvent,
        boardRevision: boardMeta?.revision ?? null,
      };
    });

    this.realtime.emitBoardEvent({
      activityEvent: created.activityEvent,
      workspaceId,
      boardId,
      boardRevision: created.boardRevision,
      comment: created.comment,
    });

    return created.comment;
  }

  async submitForReview(
    actor: AuthenticatedActor,
    taskId: string,
    input: SubmitForReviewInput,
  ): Promise<SubmitForReviewResponse> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:submit_review",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const boardWhere: Prisma.BoardWhereInput = {
        id: boardId,
        workspaceId,
        ...(input.expectedBoardRevision !== undefined
          ? { revision: input.expectedBoardRevision }
          : {}),
      };
      const locked = await tx.board.updateMany({
        where: boardWhere,
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        include: {
          column: { select: { id: true, name: true, category: true } },
        },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      if (task.column.category === WorkflowCategory.DONE) {
        throw new ConflictException(
          `Task ${task.taskKey} is already in Done.`,
        );
      }

      const reviewCol = await this.ensureWorkflowColumn(
        tx,
        boardId,
        WorkflowCategory.REVIEW,
        "Review",
      );

      if (task.columnId !== reviewCol.id) {
        const posAgg = await tx.task.aggregate({
          where: { columnId: reviewCol.id, archivedAt: null },
          _max: { position: true },
        });
        const nextPosition = (posAgg._max.position ?? -1) + 1;

        await tx.task.update({
          where: { id: task.id },
          data: {
            columnId: reviewCol.id,
            position: nextPosition,
          },
        });
        await this.compactColumn(tx, task.columnId);
      }

      const commentLines = [`Submitted for review: ${input.summary.trim()}`];
      if (input.testsRun.length > 0) {
        commentLines.push(
          `Tests run:\n${input.testsRun.map((t) => `- ${t}`).join("\n")}`,
        );
      }
      if (input.evidence.length > 0) {
        commentLines.push(
          `Evidence:\n${input.evidence.map((e) => `- ${e}`).join("\n")}`,
        );
      }

      const comment = await tx.taskComment.create({
        data: {
          boardId,
          taskId: task.id,
          authorUserId: actor.id,
          authorType: actor.actorType,
          authorLabel: actor.name,
          body: commentLines.join("\n\n"),
          metadata: {
            kind: "review_submission",
            summary: input.summary.trim(),
            testsRun: input.testsRun,
            evidence: input.evidence,
          } as Prisma.InputJsonValue,
        },
      });

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.submitted_for_review",
        changes: {
          taskKey: task.taskKey,
          title: task.title,
          fromColumn: task.column.name,
          toColumn: reviewCol.name,
          testsRunCount: input.testsRun.length,
          evidenceCount: input.evidence.length,
        },
      });

      const [detail, board] = await Promise.all([
        this.loadTaskDetail(tx, task.id),
        loadBoardOrThrow(tx, workspaceId, boardId),
      ]);

      return {
        task: detail,
        comment: this.serializeComment(comment),
        board,
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision ?? 0,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
      comment: result!.comment,
    });

    return {
      task: result!.task,
      comment: result!.comment,
      board: result!.board,
    };
  }

  async createTask(
    actor: AuthenticatedActor,
    boardId: string,
    input: CreateTaskInput,
  ): Promise<{ createdTaskId: string; board: BoardDto }> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "task:write",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const column = await tx.column.findFirst({
        where: { id: input.columnId, boardId },
        select: { id: true, name: true, category: true },
      });
      if (!column) {
        throw new BadRequestException(
          `Column "${input.columnId}" does not belong to board "${boardId}".`,
        );
      }

      assertColumnTransitionAllowed(actor, column.category);

      const boardWhere: Prisma.BoardWhereInput = {
        id: boardId,
        workspaceId,
        ...(input.expectedBoardRevision !== undefined
          ? { revision: input.expectedBoardRevision }
          : {}),
      };

      const locked = await tx.board.updateMany({
        where: boardWhere,
        data: {
          revision: { increment: 1 },
          nextTaskNumber: { increment: 1 },
        },
      });
      if (locked.count === 0) {
        return null;
      }

      const board = await tx.board.findUniqueOrThrow({
        where: { id: boardId },
        select: { keyPrefix: true, nextTaskNumber: true },
      });

      const posAgg = await tx.task.aggregate({
        where: { columnId: column.id, archivedAt: null },
        _max: { position: true },
      });
      const position = (posAgg._max.position ?? -1) + 1;
      const taskNumber = board.nextTaskNumber - 1;
      const taskKey = `${board.keyPrefix}-${taskNumber}`;

      const created = await tx.task.create({
        data: {
          boardId,
          columnId: column.id,
          taskKey,
          title: input.title.trim(),
          description: input.description ?? "",
          ...(input.priority
            ? { priority: toPrismaPriority(input.priority) }
            : {}),
          acceptanceCriteria: (input.acceptanceCriteria ?? []).map((item) =>
            item.trim(),
          ),
          position,
          subtasks: {
            create: input.subtasks.map((sub, idx) => ({
              title: sub.title.trim(),
              isCompleted: sub.isCompleted ?? false,
              position: idx,
            })),
          },
        },
        select: { id: true, taskKey: true, title: true },
      });

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: created.id,
        actor,
        entityType: "task",
        entityId: created.id,
        action: "task.created",
        changes: {
          taskKey: created.taskKey,
          title: created.title,
          columnName: column.name,
        },
      });

      return {
        createdTaskId: created.id,
        board: await loadBoardOrThrow(tx, workspaceId, boardId),
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision ?? 0,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return {
      createdTaskId: result!.createdTaskId,
      board: result!.board,
    };
  }

  async updateTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: UpdateTaskInput,
  ): Promise<BoardDto> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:write",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        select: {
          id: true,
          taskKey: true,
          title: true,
          description: true,
          columnId: true,
        },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      let nextColumnId = task.columnId;
      let nextPosition: number | undefined;

      if (input.columnId && input.columnId !== task.columnId) {
        const destColumn = await tx.column.findFirst({
          where: { id: input.columnId, boardId },
          select: { id: true, category: true },
        });
        if (!destColumn) {
          throw new BadRequestException(
            `Target column "${input.columnId}" does not belong to board "${boardId}".`,
          );
        }
        assertColumnTransitionAllowed(actor, destColumn.category);
        nextColumnId = destColumn.id;
      }

      const locked = await tx.board.updateMany({
        where: {
          id: boardId,
          workspaceId,
          revision: input.expectedBoardRevision,
        },
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      if (nextColumnId !== task.columnId) {
        const posAgg = await tx.task.aggregate({
          where: { columnId: nextColumnId, archivedAt: null },
          _max: { position: true },
        });
        nextPosition = (posAgg._max.position ?? -1) + 1;
      }

      const nextTitle =
        input.title !== undefined ? input.title.trim() : task.title;
      const nextDescription =
        input.description !== undefined ? input.description : task.description;

      await tx.task.update({
        where: { id: task.id },
        data: {
          ...(input.title !== undefined ? { title: nextTitle } : {}),
          ...(input.description !== undefined
            ? { description: nextDescription }
            : {}),
          ...(input.priority !== undefined
            ? { priority: toPrismaPriority(input.priority) }
            : {}),
          ...(input.acceptanceCriteria !== undefined
            ? {
                acceptanceCriteria: input.acceptanceCriteria.map((item) =>
                  item.trim(),
                ),
              }
            : {}),
          ...(nextColumnId !== task.columnId
            ? { columnId: nextColumnId, position: nextPosition }
            : {}),
        },
      });

      if (nextColumnId !== task.columnId) {
        await this.compactColumn(tx, task.columnId);
      }

      if (input.subtasks !== undefined) {
        const existingSubtasks = await tx.subtask.findMany({
          where: { taskId: task.id },
          select: { id: true },
        });
        const existingIds = new Set(existingSubtasks.map((s) => s.id));
        const keptIds = new Set(
          input.subtasks
            .map((s) => s.id)
            .filter((id): id is string => Boolean(id && existingIds.has(id))),
        );
        const removedIds = existingSubtasks
          .filter((s) => !keptIds.has(s.id))
          .map((s) => s.id);

        if (removedIds.length > 0) {
          await tx.subtask.deleteMany({
            where: { taskId: task.id, id: { in: removedIds } },
          });
        }

        for (let idx = 0; idx < input.subtasks.length; idx++) {
          const sub = input.subtasks[idx];
          if (sub.id && existingIds.has(sub.id)) {
            await tx.subtask.update({
              where: { id: sub.id },
              data: {
                title: sub.title.trim(),
                isCompleted: sub.isCompleted,
                position: idx,
              },
            });
          } else {
            await tx.subtask.create({
              data: {
                taskId: task.id,
                title: sub.title.trim(),
                isCompleted: sub.isCompleted,
                position: idx,
              },
            });
          }
        }
      }

      const changes: Record<string, unknown> = { taskKey: task.taskKey };
      if (nextTitle !== task.title) {
        changes.title = { from: task.title, to: nextTitle };
      }
      if (nextDescription !== task.description) {
        changes.descriptionUpdated = true;
      }
      if (input.priority !== undefined) {
        changes.priority = input.priority;
      }
      if (nextColumnId !== task.columnId) {
        changes.columnId = { from: task.columnId, to: nextColumnId };
      }
      if (input.subtasks !== undefined) {
        changes.subtaskCount = input.subtasks.length;
      }
      if (input.acceptanceCriteria !== undefined) {
        changes.acceptanceCriteriaCount = input.acceptanceCriteria.length;
      }

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.updated",
        changes,
      });

      return {
        board: await loadBoardOrThrow(tx, workspaceId, boardId),
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return result!.board;
  }

  async moveTask(
    actor: AuthenticatedActor,
    taskId: string,
    input: MoveTaskInput,
  ): Promise<BoardDto> {
    if (input.beforeTaskId === taskId) {
      throw new BadRequestException("A task cannot be placed before itself.");
    }

    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:write",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const targetColumn = await tx.column.findFirst({
        where: { id: input.targetColumnId, boardId },
        select: { id: true, name: true, category: true },
      });
      if (!targetColumn) {
        throw new BadRequestException(
          `Target column "${input.targetColumnId}" does not belong to board "${boardId}".`,
        );
      }

      assertColumnTransitionAllowed(actor, targetColumn.category);

      const locked = await tx.board.updateMany({
        where: {
          id: boardId,
          workspaceId,
          revision: input.expectedBoardRevision,
        },
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        select: {
          id: true,
          taskKey: true,
          title: true,
          columnId: true,
          column: { select: { name: true } },
        },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      if (input.beforeTaskId !== null) {
        const anchor = await tx.task.findFirst({
          where: {
            id: input.beforeTaskId,
            boardId,
            columnId: targetColumn.id,
            archivedAt: null,
          },
          select: { id: true },
        });
        if (!anchor) {
          throw new BadRequestException(
            `Anchor task "${input.beforeTaskId}" does not belong to target column "${targetColumn.id}".`,
          );
        }
      }

      const sourceColumnId = task.columnId;
      const sameColumn = sourceColumnId === targetColumn.id;

      const targetTasks = await tx.task.findMany({
        where: { columnId: targetColumn.id, archivedAt: null },
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: { id: true, position: true },
      });

      const nextTargetIds = targetTasks
        .map((t) => t.id)
        .filter((id) => id !== task.id);

      if (input.beforeTaskId === null) {
        nextTargetIds.push(task.id);
      } else {
        const anchorIndex = nextTargetIds.indexOf(input.beforeTaskId);
        if (anchorIndex === -1) {
          throw new BadRequestException(
            `Anchor task "${input.beforeTaskId}" is not in target column "${targetColumn.id}".`,
          );
        }
        nextTargetIds.splice(anchorIndex, 0, task.id);
      }

      for (let pos = 0; pos < nextTargetIds.length; pos++) {
        const id = nextTargetIds[pos];
        const prev = targetTasks.find((t) => t.id === id);
        if (id === task.id || prev?.position !== pos) {
          await tx.task.update({
            where: { id },
            data: { columnId: targetColumn.id, position: pos },
          });
        }
      }

      if (!sameColumn) {
        await this.compactColumn(tx, sourceColumnId);
      }

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.moved",
        changes: {
          taskKey: task.taskKey,
          title: task.title,
          fromColumn: task.column.name,
          toColumn: targetColumn.name,
        },
      });

      return {
        board: await loadBoardOrThrow(tx, workspaceId, boardId),
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return result!.board;
  }

  async toggleSubtask(
    actor: AuthenticatedActor,
    taskId: string,
    subtaskId: string,
    input: ToggleSubtaskInput,
  ): Promise<BoardDto> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:write",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.board.updateMany({
        where: {
          id: boardId,
          workspaceId,
          revision: input.expectedBoardRevision,
        },
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      const subtask = await tx.subtask.findFirst({
        where: { id: subtaskId, taskId },
        include: { task: { select: { taskKey: true } } },
      });
      if (!subtask) {
        throw new NotFoundException(`Subtask "${subtaskId}" was not found.`);
      }

      await tx.subtask.update({
        where: { id: subtask.id },
        data: { isCompleted: input.isCompleted },
      });

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId,
        actor,
        entityType: "subtask",
        entityId: subtask.id,
        action: "subtask.toggled",
        changes: {
          taskKey: subtask.task.taskKey,
          title: subtask.title,
          isCompleted: input.isCompleted,
        },
      });

      return {
        board: await loadBoardOrThrow(tx, workspaceId, boardId),
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return result!.board;
  }

  async deleteTask(
    actor: AuthenticatedActor,
    taskId: string,
    expectedBoardRevision?: number,
  ): Promise<BoardDto> {
    const { workspaceId, boardId } = await this.policy.requireTaskAccess(
      actor,
      taskId,
      "task:delete",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.board.updateMany({
        where: {
          id: boardId,
          workspaceId,
          ...(expectedBoardRevision !== undefined
            ? { revision: expectedBoardRevision }
            : {}),
        },
        data: { revision: { increment: 1 } },
      });
      if (locked.count === 0) {
        return null;
      }

      const task = await tx.task.findFirst({
        where: { id: taskId, boardId, archivedAt: null },
        select: { id: true, taskKey: true, title: true, columnId: true },
      });
      if (!task) {
        throw new NotFoundException(`Task "${taskId}" was not found.`);
      }

      await tx.task.delete({ where: { id: task.id } });
      await this.compactColumn(tx, task.columnId);

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: null,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.deleted",
        changes: {
          taskKey: task.taskKey,
          title: task.title,
        },
      });

      return {
        board: await loadBoardOrThrow(tx, workspaceId, boardId),
        activityEvent,
      };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        expectedBoardRevision ?? 0,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId,
      boardRevision: result!.board.revision,
      board: result!.board,
    });

    return result!.board;
  }

  private async compactColumn(
    tx: Prisma.TransactionClient,
    columnId: string,
  ): Promise<void> {
    const remaining = await tx.task.findMany({
      where: { columnId, archivedAt: null },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: { id: true, position: true },
    });
    for (let pos = 0; pos < remaining.length; pos++) {
      if (remaining[pos].position !== pos) {
        await tx.task.update({
          where: { id: remaining[pos].id },
          data: { position: pos },
        });
      }
    }
  }
}
