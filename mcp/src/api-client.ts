export class KanbanApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly payload?: unknown,
  ) {
    super(message);
    this.name = "KanbanApiError";
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
}

export interface BoardSummary {
  id: string;
  name: string;
  keyPrefix: string;
  revision: number;
  columnCount: number;
  taskCount: number;
  columns: Array<{
    id: string;
    name: string;
    category: string;
    taskCount: number;
  }>;
}

export interface BoardsListPayload {
  workspace: {
    id: string;
    slug: string;
    name: string;
    role: string;
  };
  boards: Array<{
    id: string;
    name: string;
    keyPrefix: string;
    revision: number;
    columns: Array<{
      id: string;
      name: string;
      category: string;
      tasks: Array<{ id: string; key: string; title: string }>;
    }>;
  }>;
}

export class KanbanApiClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.token = config.token.trim();
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  private async request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const rawText = await res.text();
      let parsed: unknown = undefined;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = rawText;
        }
      }

      if (!res.ok) {
        let message = `API request ${method} ${path} failed with HTTP ${res.status}.`;
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          "message" in parsed
        ) {
          const msg = (parsed as { message?: unknown }).message;
          if (typeof msg === "string" && msg.trim()) {
            message = msg;
          } else if (Array.isArray(msg)) {
            message = msg.map(String).join("; ");
          }
        }
        throw new KanbanApiError(res.status, message, parsed);
      }

      return parsed as T;
    } catch (error) {
      if (error instanceof KanbanApiError) {
        throw error;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new KanbanApiError(
          504,
          `API request ${method} ${path} timed out after ${this.timeoutMs}ms.`,
        );
      }
      const message =
        error instanceof Error ? error.message : "Unknown network error";
      throw new KanbanApiError(
        503,
        `Failed to reach Kanban API at ${this.baseUrl}: ${message}`,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  listBoards() {
    return this.request<BoardsListPayload>("GET", "/boards");
  }

  getBoard(boardId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/boards/${encodeURIComponent(boardId)}`,
    );
  }

  getTask(taskId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/tasks/${encodeURIComponent(taskId)}`,
    );
  }

  getTaskDependencies(taskId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/tasks/${encodeURIComponent(taskId)}/dependencies`,
    );
  }

  getNextTask(boardId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/boards/${encodeURIComponent(boardId)}/next-task`,
    );
  }

  claimTask(
    taskId: string,
    input: { agentName?: string; expectedBoardRevision?: number },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/tasks/${encodeURIComponent(taskId)}/claim`,
      input,
    );
  }

  addComment(
    taskId: string,
    input: { body: string; metadata?: Record<string, unknown> },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/tasks/${encodeURIComponent(taskId)}/comments`,
      input,
    );
  }

  submitForReview(
    taskId: string,
    input: {
      summary: string;
      testsRun: string[];
      evidence: string[];
      expectedBoardRevision?: number;
    },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/tasks/${encodeURIComponent(taskId)}/submit-for-review`,
      input,
    );
  }

  createTask(
    boardId: string,
    input: {
      columnId: string;
      title: string;
      description?: string;
      priority?: "low" | "medium" | "high" | "urgent";
      acceptanceCriteria?: string[];
      subtasks?: Array<{ title: string; isCompleted?: boolean }>;
      expectedBoardRevision?: number;
    },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/boards/${encodeURIComponent(boardId)}/tasks`,
      input,
    );
  }

  updateTask(
    taskId: string,
    input: {
      expectedBoardRevision: number;
      title?: string;
      description?: string;
      priority?: "low" | "medium" | "high" | "urgent";
      columnId?: string;
      acceptanceCriteria?: string[];
      subtasks?: Array<{ id?: string; title: string; isCompleted: boolean }>;
    },
  ) {
    return this.request<Record<string, unknown>>(
      "PATCH",
      `/tasks/${encodeURIComponent(taskId)}`,
      input,
    );
  }

  moveTask(
    taskId: string,
    input: {
      targetColumnId: string;
      beforeTaskId: string | null;
      expectedBoardRevision: number;
    },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/tasks/${encodeURIComponent(taskId)}/move`,
      input,
    );
  }

  searchProjectKnowledge(
    boardId: string,
    input: {
      query: string;
      limit?: number;
      mode?: "hybrid" | "keyword" | "vector";
    },
  ) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/boards/${encodeURIComponent(boardId)}/knowledge/search`,
      input,
    );
  }
}
