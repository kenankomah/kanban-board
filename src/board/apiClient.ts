import {
  boardDtoSchema,
  boardsListResponseSchema,
  conflictErrorSchema,
  importBoardsResponseSchema,
  type BoardDto,
  type BoardsListResponse,
  type CreateBoardInput,
  type CreateTaskInput,
  type ImportBoardsInput,
  type ImportBoardsResponse,
  type MoveTaskInput,
  type ToggleSubtaskInput,
  type UpdateBoardInput,
  type UpdateTaskInput,
} from "../../shared/contracts";
import type { Board } from "./model";
import { z } from "zod";

const createTaskResponseSchema = z.object({
  createdTaskId: z.string().min(1),
  board: boardDtoSchema,
});

export class ApiConflictError extends Error {
  readonly statusCode = 409;
  readonly latestRevision: number;
  readonly board: BoardDto;

  constructor(message: string, latestRevision: number, board: BoardDto) {
    super(message);
    this.name = "ApiConflictError";
    this.latestRevision = latestRevision;
    this.board = board;
  }
}

export class ApiRequestError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.statusCode = statusCode;
  }
}

export function dtoToBoard(dto: BoardDto): Board {
  return {
    id: dto.id,
    name: dto.name,
    keyPrefix: dto.keyPrefix,
    revision: dto.revision,
    columns: dto.columns.map((column) => ({
      id: column.id,
      name: column.name,
      category: column.category,
      tasks: column.tasks.map((task) => ({
        id: task.id,
        key: task.key,
        title: task.title,
        description: task.description,
        subtasks: task.subtasks.map((sub) => ({
          id: sub.id,
          title: sub.title,
          isCompleted: sub.isCompleted,
        })),
      })),
    })),
  };
}

export class KanbanApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private async request<T>(
    path: string,
    init: RequestInit,
    schema?: z.ZodType<T>,
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });

    const text = await response.text();
    let payload: unknown = undefined;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
    }

    if (!response.ok) {
      if (response.status === 409) {
        const parsedConflict = conflictErrorSchema.safeParse(payload);
        if (parsedConflict.success) {
          throw new ApiConflictError(
            parsedConflict.data.message,
            parsedConflict.data.latestRevision,
            parsedConflict.data.board,
          );
        }
      }
      const message =
        typeof payload === "object" &&
        payload !== null &&
        "message" in payload &&
        typeof (payload as { message?: unknown }).message === "string"
          ? (payload as { message: string }).message
          : `Request failed with status ${response.status}.`;
      throw new ApiRequestError(response.status, message);
    }

    if (!schema) {
      return payload as T;
    }
    return schema.parse(payload);
  }

  listBoards(): Promise<BoardsListResponse> {
    return this.request("/boards", { method: "GET" }, boardsListResponseSchema);
  }

  getBoard(boardId: string): Promise<BoardDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}`,
      { method: "GET" },
      boardDtoSchema,
    );
  }

  createBoard(input: CreateBoardInput): Promise<BoardDto> {
    return this.request(
      "/boards",
      { method: "POST", body: JSON.stringify(input) },
      boardDtoSchema,
    );
  }

  updateBoard(boardId: string, input: UpdateBoardInput): Promise<BoardDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      boardDtoSchema,
    );
  }

  deleteBoard(boardId: string): Promise<{ deletedId: string }> {
    return this.request(`/boards/${encodeURIComponent(boardId)}`, {
      method: "DELETE",
    });
  }

  importBoards(input: ImportBoardsInput): Promise<ImportBoardsResponse> {
    return this.request(
      "/boards/import",
      { method: "POST", body: JSON.stringify(input) },
      importBoardsResponseSchema,
    );
  }

  createTask(
    boardId: string,
    input: CreateTaskInput,
  ): Promise<{ createdTaskId: string; board: BoardDto }> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/tasks`,
      { method: "POST", body: JSON.stringify(input) },
      createTaskResponseSchema,
    );
  }

  updateTask(taskId: string, input: UpdateTaskInput): Promise<BoardDto> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      boardDtoSchema,
    );
  }

  moveTask(taskId: string, input: MoveTaskInput): Promise<BoardDto> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/move`,
      { method: "POST", body: JSON.stringify(input) },
      boardDtoSchema,
    );
  }

  toggleSubtask(
    taskId: string,
    subtaskId: string,
    input: ToggleSubtaskInput,
  ): Promise<BoardDto> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/subtasks/${encodeURIComponent(subtaskId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      boardDtoSchema,
    );
  }

  deleteTask(
    taskId: string,
    expectedBoardRevision?: number,
  ): Promise<BoardDto> {
    const query =
      expectedBoardRevision !== undefined
        ? `?expectedBoardRevision=${expectedBoardRevision}`
        : "";
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}${query}`,
      { method: "DELETE" },
      boardDtoSchema,
    );
  }
}
