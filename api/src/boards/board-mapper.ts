import { ConflictException, NotFoundException } from "@nestjs/common";
import {
  ActorType as PrismaActorType,
  Prisma,
  type PrismaClient,
  TaskPriority as PrismaTaskPriority,
  WorkflowCategory as PrismaWorkflowCategory,
} from "@prisma/client";
import {
  deriveKeyPrefix,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  type ActorTypeDto,
  type BoardDto,
  type TaskPriorityDto,
  type WorkflowCategory,
} from "../../../shared/contracts";

export { deriveKeyPrefix, normalizeKeyPrefix, resolveUniqueKeyPrefix };

export function isBoardKeyPrefixUniqueError(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== "P2002"
  ) {
    return false;
  }
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.includes("workspaceId") && target.includes("keyPrefix");
  }
  if (typeof target === "string") {
    return target.includes("keyPrefix");
  }
  return false;
}

type DbClient = PrismaClient | Prisma.TransactionClient;

export const boardInclude = {
  columns: {
    orderBy: { position: "asc" as const },
    include: {
      tasks: {
        where: { archivedAt: null },
        orderBy: { position: "asc" as const },
        include: {
          subtasks: {
            orderBy: { position: "asc" as const },
          },
          dependencies: {
            select: { dependsOnTaskId: true },
          },
        },
      },
    },
  },
} satisfies Prisma.BoardInclude;

export type BoardWithRelations = Prisma.BoardGetPayload<{
  include: typeof boardInclude;
}>;

export function fromPrismaCategory(
  category: PrismaWorkflowCategory,
): WorkflowCategory {
  switch (category) {
    case PrismaWorkflowCategory.BACKLOG:
      return "backlog";
    case PrismaWorkflowCategory.TODO:
      return "todo";
    case PrismaWorkflowCategory.IN_PROGRESS:
      return "in_progress";
    case PrismaWorkflowCategory.REVIEW:
      return "review";
    case PrismaWorkflowCategory.DONE:
      return "done";
    default:
      return "custom";
  }
}

export function toPrismaCategory(
  category: WorkflowCategory,
): PrismaWorkflowCategory {
  switch (category) {
    case "backlog":
      return PrismaWorkflowCategory.BACKLOG;
    case "todo":
      return PrismaWorkflowCategory.TODO;
    case "in_progress":
      return PrismaWorkflowCategory.IN_PROGRESS;
    case "review":
      return PrismaWorkflowCategory.REVIEW;
    case "done":
      return PrismaWorkflowCategory.DONE;
    default:
      return PrismaWorkflowCategory.CUSTOM;
  }
}

export function fromPrismaPriority(
  priority: PrismaTaskPriority,
): TaskPriorityDto {
  switch (priority) {
    case PrismaTaskPriority.LOW:
      return "low";
    case PrismaTaskPriority.HIGH:
      return "high";
    case PrismaTaskPriority.URGENT:
      return "urgent";
    default:
      return "medium";
  }
}

export function toPrismaPriority(
  priority: TaskPriorityDto,
): PrismaTaskPriority {
  switch (priority) {
    case "low":
      return PrismaTaskPriority.LOW;
    case "high":
      return PrismaTaskPriority.HIGH;
    case "urgent":
      return PrismaTaskPriority.URGENT;
    default:
      return PrismaTaskPriority.MEDIUM;
  }
}

export function fromPrismaActorType(
  actorType: PrismaActorType,
): ActorTypeDto {
  switch (actorType) {
    case PrismaActorType.AGENT:
      return "agent";
    case PrismaActorType.SYSTEM:
      return "system";
    default:
      return "user";
  }
}

export function serializeBoard(board: BoardWithRelations): BoardDto {
  return {
    id: board.id,
    name: board.name,
    keyPrefix: board.keyPrefix,
    revision: board.revision,
    createdAt: board.createdAt.toISOString(),
    updatedAt: board.updatedAt.toISOString(),
    columns: board.columns.map((column) => ({
      id: column.id,
      name: column.name,
      category: fromPrismaCategory(column.category),
      tasks: column.tasks.map((task) => ({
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
        dependsOnTaskIds: task.dependencies.map((d) => d.dependsOnTaskId),
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString(),
        subtasks: task.subtasks.map((subtask) => ({
          id: subtask.id,
          title: subtask.title,
          isCompleted: subtask.isCompleted,
        })),
      })),
    })),
  };
}

export async function loadBoardOrThrow(
  db: DbClient,
  workspaceId: string,
  boardId: string,
): Promise<BoardDto> {
  const board = await db.board.findFirst({
    where: { id: boardId, workspaceId },
    include: boardInclude,
  });
  if (!board) {
    throw new NotFoundException(`Board "${boardId}" was not found.`);
  }
  return serializeBoard(board);
}

export async function throwBoardRevisionConflict(
  db: DbClient,
  workspaceId: string,
  boardId: string,
  expectedRevision: number,
): Promise<never> {
  const latest = await loadBoardOrThrow(db, workspaceId, boardId);
  throw new ConflictException({
    statusCode: 409,
    error: "Conflict",
    message: `Board revision mismatch: expected ${expectedRevision}, latest is ${latest.revision}.`,
    latestRevision: latest.revision,
    board: latest,
  });
}
