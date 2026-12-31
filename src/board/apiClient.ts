import {
  acceptInvitationResponseSchema,
  activityListResponseSchema,
  agentTokenDtoSchema,
  aiRunsListResponseSchema,
  applySprintProposalResponseSchema,
  askBoardResponseSchema,
  authProvidersResponseSchema,
  authSessionResponseSchema,
  boardDtoSchema,
  boardGitHubIntegrationResponseSchema,
  boardsListResponseSchema,
  boardSummariesResponseSchema,
  boardSummaryDtoSchema,
  briefProposalResponseSchema,
  commitBriefBoardResponseSchema,
  conflictErrorSchema,
  createAgentTokenResponseSchema,
  createInvitationResponseSchema,
  documentDtoSchema,
  githubDiffJobDtoSchema,
  importBoardsResponseSchema,
  indexDocumentResponseSchema,
  invitationDtoSchema,
  memberDtoSchema,
  refineTaskResponseSchema,
  searchKnowledgeResponseSchema,
  sprintProposalDtoSchema,
  summaryScheduleDtoSchema,
  taskCommentDtoSchema,
  taskGitHubActivityResponseSchema,
  upsertGitHubRepoLinkResponseSchema,
  validateBriefDraftResponseSchema,
  validateSprintProposalSubsetResponseSchema,
  workspaceSummaryDtoSchema,
  type AcceptInvitationInput,
  type AcceptInvitationResponse,
  type ActivityListResponse,
  type AddTaskCommentInput,
  type AgentTokenDto,
  type AiRunsListResponse,
  type ApplySprintProposalInput,
  type ApplySprintProposalResponse,
  type AskBoardInput,
  type AskBoardResponse,
  type AuthProvidersResponse,
  type AuthSessionResponse,
  type BoardDto,
  type BoardGitHubIntegrationResponse,
  type BoardsListResponse,
  type BoardSummariesResponse,
  type BoardSummaryDto,
  type BriefProposalInput,
  type BriefProposalResponse,
  type CommitBriefBoardInput,
  type CommitBriefBoardResponse,
  type CreateAgentTokenInput,
  type CreateAgentTokenResponse,
  type CreateBoardInput,
  type CreateDocumentInput,
  type CreateInvitationInput,
  type CreateInvitationResponse,
  type CreateSprintProposalInput,
  type CreateTaskInput,
  type CreateWorkspaceInput,
  type DocumentDto,
  type GenerateBoardSummaryInput,
  type GitHubDiffJobDto,
  type ImportBoardsInput,
  type ImportBoardsResponse,
  type IndexDocumentResponse,
  type InvitationDto,
  type LoginInput,
  type MemberDto,
  type MoveTaskInput,
  type RefineTaskInput,
  type RefineTaskResponse,
  type RegisterInput,
  type SearchKnowledgeInput,
  type SearchKnowledgeResponse,
  type SprintProposalDto,
  type SummaryScheduleDto,
  type TaskCommentDto,
  type TaskGitHubActivityResponse,
  type ToggleSubtaskInput,
  type UpdateBoardInput,
  type UpdateDocumentInput,
  type UpdateMemberRoleInput,
  type UpdateSummaryScheduleInput,
  type UpsertGitHubRepoLinkInput,
  type UpsertGitHubRepoLinkResponse,
  type ValidateSprintProposalSubsetInput,
  type ValidateSprintProposalSubsetResponse,
  type UpdateTaskInput,
  type ValidateBriefDraftInput,
  type ValidateBriefDraftResponse,
  type WorkspaceSummaryDto,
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
        priority: task.priority,
        assigneeType: task.assigneeType,
        assigneeId: task.assigneeId,
        assigneeLabel: task.assigneeLabel,
        claimedAt: task.claimedAt,
        acceptanceCriteria: task.acceptanceCriteria,
        dependsOnTaskIds: task.dependsOnTaskIds,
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
      credentials: "include",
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

  me(): Promise<AuthSessionResponse> {
    return this.request("/auth/me", { method: "GET" }, authSessionResponseSchema);
  }

  getAuthProviders(): Promise<AuthProvidersResponse> {
    return this.request(
      "/auth/providers",
      { method: "GET" },
      authProvidersResponseSchema,
    );
  }

  buildGoogleAuthStartUrl(options: {
    mode: "login" | "register";
    workspaceName?: string;
    redirectTo?: string;
    startPath?: string;
  }): string {
    const startPath = options.startPath?.startsWith("/")
      ? options.startPath
      : "/auth/google/start";
    const url = new URL(`${this.baseUrl}${startPath}`);
    url.searchParams.set("mode", options.mode);
    if (options.workspaceName?.trim()) {
      url.searchParams.set("workspaceName", options.workspaceName.trim());
    }
    if (options.redirectTo?.trim()) {
      url.searchParams.set("redirectTo", options.redirectTo.trim());
    }
    return url.toString();
  }

  register(input: RegisterInput): Promise<AuthSessionResponse> {
    return this.request(
      "/auth/register",
      { method: "POST", body: JSON.stringify(input) },
      authSessionResponseSchema,
    );
  }

  login(input: LoginInput): Promise<AuthSessionResponse> {
    return this.request(
      "/auth/login",
      { method: "POST", body: JSON.stringify(input) },
      authSessionResponseSchema,
    );
  }

  logout(): Promise<{ ok: true }> {
    return this.request("/auth/logout", { method: "POST" });
  }

  listWorkspaces(): Promise<WorkspaceSummaryDto[]> {
    return this.request(
      "/workspaces",
      { method: "GET" },
      z.array(workspaceSummaryDtoSchema),
    );
  }

  createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceSummaryDto> {
    return this.request(
      "/workspaces",
      { method: "POST", body: JSON.stringify(input) },
      workspaceSummaryDtoSchema,
    );
  }

  listMembers(workspaceId: string): Promise<MemberDto[]> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/members`,
      { method: "GET" },
      z.array(memberDtoSchema),
    );
  }

  updateMemberRole(
    workspaceId: string,
    userId: string,
    input: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      memberDtoSchema,
    );
  }

  removeMember(
    workspaceId: string,
    userId: string,
  ): Promise<{ removedUserId: string }> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );
  }

  listInvitations(workspaceId: string): Promise<InvitationDto[]> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { method: "GET" },
      z.array(invitationDtoSchema),
    );
  }

  createInvitation(
    workspaceId: string,
    input: CreateInvitationInput,
  ): Promise<CreateInvitationResponse> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { method: "POST", body: JSON.stringify(input) },
      createInvitationResponseSchema,
    );
  }

  revokeInvitation(
    workspaceId: string,
    invitationId: string,
  ): Promise<{ revokedId: string }> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}`,
      { method: "DELETE" },
    );
  }

  acceptInvitation(
    input: AcceptInvitationInput,
  ): Promise<AcceptInvitationResponse> {
    return this.request(
      "/invitations/accept",
      { method: "POST", body: JSON.stringify(input) },
      acceptInvitationResponseSchema,
    );
  }

  listWorkspaceActivity(workspaceId: string): Promise<ActivityListResponse> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/activity`,
      { method: "GET" },
      activityListResponseSchema,
    );
  }

  listBoardActivity(boardId: string): Promise<ActivityListResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/activity`,
      { method: "GET" },
      activityListResponseSchema,
    );
  }

  listBoards(workspaceId?: string): Promise<BoardsListResponse> {
    const query = workspaceId
      ? `?workspaceId=${encodeURIComponent(workspaceId)}`
      : "";
    return this.request(
      `/boards${query}`,
      { method: "GET" },
      boardsListResponseSchema,
    );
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

  refineTask(
    taskId: string,
    input: RefineTaskInput = {},
  ): Promise<RefineTaskResponse> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/refine`,
      { method: "POST", body: JSON.stringify(input) },
      refineTaskResponseSchema,
    );
  }

  proposeBoardFromBrief(
    input: BriefProposalInput,
  ): Promise<BriefProposalResponse> {
    return this.request(
      "/ai/brief/propose",
      { method: "POST", body: JSON.stringify(input) },
      briefProposalResponseSchema,
    );
  }

  validateBriefDraft(
    input: ValidateBriefDraftInput,
  ): Promise<ValidateBriefDraftResponse> {
    return this.request(
      "/ai/brief/validate",
      { method: "POST", body: JSON.stringify(input) },
      validateBriefDraftResponseSchema,
    );
  }

  commitBriefBoard(
    input: CommitBriefBoardInput,
  ): Promise<CommitBriefBoardResponse> {
    return this.request(
      "/ai/brief/commit",
      { method: "POST", body: JSON.stringify(input) },
      commitBriefBoardResponseSchema,
    );
  }

  listAiRuns(workspaceId: string, limit = 30): Promise<AiRunsListResponse> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/ai/runs?limit=${limit}`,
      { method: "GET" },
      aiRunsListResponseSchema,
    );
  }

  listAgentTokens(workspaceId: string): Promise<AgentTokenDto[]> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/agent-tokens`,
      { method: "GET" },
      z.array(agentTokenDtoSchema),
    );
  }

  createAgentToken(
    workspaceId: string,
    input: CreateAgentTokenInput,
  ): Promise<CreateAgentTokenResponse> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/agent-tokens`,
      { method: "POST", body: JSON.stringify(input) },
      createAgentTokenResponseSchema,
    );
  }

  revokeAgentToken(
    workspaceId: string,
    tokenId: string,
  ): Promise<{ revokedId: string }> {
    return this.request(
      `/workspaces/${encodeURIComponent(workspaceId)}/agent-tokens/${encodeURIComponent(tokenId)}`,
      { method: "DELETE" },
    );
  }

  listTaskComments(taskId: string): Promise<TaskCommentDto[]> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/comments`,
      { method: "GET" },
      z.array(taskCommentDtoSchema),
    );
  }

  addTaskComment(
    taskId: string,
    input: AddTaskCommentInput,
  ): Promise<TaskCommentDto> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/comments`,
      { method: "POST", body: JSON.stringify(input) },
      taskCommentDtoSchema,
    );
  }

  listBoardDocuments(boardId: string): Promise<DocumentDto[]> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/documents`,
      { method: "GET" },
      z.array(documentDtoSchema),
    );
  }

  createBoardDocument(
    boardId: string,
    input: CreateDocumentInput,
  ): Promise<IndexDocumentResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/documents`,
      { method: "POST", body: JSON.stringify(input) },
      indexDocumentResponseSchema,
    );
  }

  updateDocument(
    documentId: string,
    input: UpdateDocumentInput,
  ): Promise<IndexDocumentResponse> {
    return this.request(
      `/documents/${encodeURIComponent(documentId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      indexDocumentResponseSchema,
    );
  }

  deleteDocument(documentId: string): Promise<{ deletedId: string }> {
    return this.request(
      `/documents/${encodeURIComponent(documentId)}`,
      { method: "DELETE" },
    );
  }

  searchKnowledge(
    boardId: string,
    input: SearchKnowledgeInput,
  ): Promise<SearchKnowledgeResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/knowledge/search`,
      { method: "POST", body: JSON.stringify(input) },
      searchKnowledgeResponseSchema,
    );
  }

  askBoard(
    boardId: string,
    input: AskBoardInput,
  ): Promise<AskBoardResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/ask`,
      { method: "POST", body: JSON.stringify(input) },
      askBoardResponseSchema,
    );
  }

  listSprintProposals(boardId: string): Promise<SprintProposalDto[]> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sprint-proposals`,
      { method: "GET" },
      z.array(sprintProposalDtoSchema),
    );
  }

  createSprintProposal(
    boardId: string,
    input: CreateSprintProposalInput,
  ): Promise<SprintProposalDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sprint-proposals`,
      { method: "POST", body: JSON.stringify(input) },
      sprintProposalDtoSchema,
    );
  }

  validateSprintProposalSubset(
    boardId: string,
    proposalId: string,
    input: ValidateSprintProposalSubsetInput,
  ): Promise<ValidateSprintProposalSubsetResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sprint-proposals/${encodeURIComponent(proposalId)}/validate`,
      { method: "POST", body: JSON.stringify(input) },
      validateSprintProposalSubsetResponseSchema,
    );
  }

  applySprintProposal(
    boardId: string,
    proposalId: string,
    input: ApplySprintProposalInput,
  ): Promise<ApplySprintProposalResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sprint-proposals/${encodeURIComponent(proposalId)}/apply`,
      { method: "POST", body: JSON.stringify(input) },
      applySprintProposalResponseSchema,
    );
  }

  rejectSprintProposal(
    boardId: string,
    proposalId: string,
  ): Promise<SprintProposalDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/sprint-proposals/${encodeURIComponent(proposalId)}/reject`,
      { method: "POST" },
      sprintProposalDtoSchema,
    );
  }

  listBoardSummaries(boardId: string): Promise<BoardSummariesResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/summaries`,
      { method: "GET" },
      boardSummariesResponseSchema,
    );
  }

  generateBoardSummary(
    boardId: string,
    input: GenerateBoardSummaryInput,
  ): Promise<BoardSummaryDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/summaries/generate`,
      { method: "POST", body: JSON.stringify(input) },
      boardSummaryDtoSchema,
    );
  }

  updateSummarySchedule(
    boardId: string,
    input: UpdateSummaryScheduleInput,
  ): Promise<SummaryScheduleDto> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/summaries/schedule`,
      { method: "PATCH", body: JSON.stringify(input) },
      summaryScheduleDtoSchema,
    );
  }

  getBoardGitHubIntegration(
    boardId: string,
  ): Promise<BoardGitHubIntegrationResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/github`,
      { method: "GET" },
      boardGitHubIntegrationResponseSchema,
    );
  }

  upsertBoardGitHubRepoLink(
    boardId: string,
    input: UpsertGitHubRepoLinkInput,
  ): Promise<UpsertGitHubRepoLinkResponse> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/github`,
      { method: "PUT", body: JSON.stringify(input) },
      upsertGitHubRepoLinkResponseSchema,
    );
  }

  deleteBoardGitHubRepoLink(boardId: string): Promise<{ unlinked: boolean }> {
    return this.request(`/boards/${encodeURIComponent(boardId)}/github`, {
      method: "DELETE",
    });
  }

  getTaskGitHubActivity(taskId: string): Promise<TaskGitHubActivityResponse> {
    return this.request(
      `/tasks/${encodeURIComponent(taskId)}/github`,
      { method: "GET" },
      taskGitHubActivityResponseSchema,
    );
  }

  processBoardGitHubDiffJobs(boardId: string): Promise<GitHubDiffJobDto[]> {
    return this.request(
      `/boards/${encodeURIComponent(boardId)}/github/jobs/process`,
      { method: "POST" },
      z.array(githubDiffJobDtoSchema),
    );
  }

  resetDemoWorkspace(): Promise<{
    ok: boolean;
    workspaceId: string;
    workspaceSlug: string;
    seededBoards: number;
  }> {
    return this.request("/demo/reset", { method: "POST" });
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }
}
