import { ConflictException, NotFoundException } from "@nestjs/common";
import {
  type Prisma,
  type PrismaClient,
  WorkflowCategory as PrismaWorkflowCategory,
} from "@prisma/client";
import type {
  BoardDto,
  WorkflowCategory,
} from "../../../shared/contracts";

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

export function deriveKeyPrefix(boardName: string): string {
  const letters = boardName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, "")[0])
    .filter(Boolean)
    .join("")
    .toUpperCase();
  if (letters.length >= 2) return letters;
  const fallback = boardName
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase();
  return fallback || "KAN";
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
