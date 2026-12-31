import { z } from "zod";
import {
  BOARD_KEY_PREFIX_REGEX,
  MAX_BOARD_KEY_PREFIX_LENGTH,
} from "./board-prefix";

export {
  BOARD_KEY_PREFIX_REGEX,
  MAX_BOARD_KEY_PREFIX_LENGTH,
  deriveKeyPrefix,
  extractPrefixFromTaskKey,
  isValidKeyPrefix,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
} from "./board-prefix";

export const boardKeyPrefixSchema = z
  .string()
  .trim()
  .min(1, "Board prefix is required.")
  .max(
    MAX_BOARD_KEY_PREFIX_LENGTH,
    `Board prefix must be at most ${MAX_BOARD_KEY_PREFIX_LENGTH} characters.`,
  )
  .transform((value) => value.toUpperCase())
  .refine(
    (value) => BOARD_KEY_PREFIX_REGEX.test(value),
    "Board prefix must contain only letters and numbers (A-Z, 0-9).",
  );

export const workflowCategorySchema = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "review",
  "done",
  "custom",
]);
export type WorkflowCategory = z.infer<typeof workflowCategorySchema>;

export const trimmedNameSchema = z.string().trim().min(1).max(200);

export function normalizeColumnKey(name: string): string {
  return name.trim().normalize("NFKC").toLowerCase();
}

export function inferColumnCategory(name: string): WorkflowCategory {
  const key = normalizeColumnKey(name);
  if (key === "backlog") return "backlog";
  if (key === "todo" || key === "to do" || key === "now") return "todo";
  if (key === "doing" || key === "in progress" || key === "next")
    return "in_progress";
  if (key === "review" || key === "in review") return "review";
  if (key === "done" || key === "completed") return "done";
  return "custom";
}

export function hasDuplicateColumnNames(names: string[]): boolean {
  const seen = new Set<string>();
  for (const name of names) {
    const key = normalizeColumnKey(name);
    if (!key) continue;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

export const subtaskDtoSchema = z.object({
  id: z.string().min(1),
  title: trimmedNameSchema,
  isCompleted: z.boolean(),
});
export type SubtaskDto = z.infer<typeof subtaskDtoSchema>;

export const taskPrioritySchema = z.enum(["low", "medium", "high", "urgent"]);
export type TaskPriorityDto = z.infer<typeof taskPrioritySchema>;

export const taskDtoSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  title: trimmedNameSchema,
  description: z.string().max(20000),
  priority: taskPrioritySchema.default("medium"),
  assigneeType: z.enum(["user", "agent", "system"]).nullable().default(null),
  assigneeId: z.string().nullable().default(null),
  assigneeLabel: z.string().nullable().default(null),
  claimedAt: z.string().nullable().default(null),
  acceptanceCriteria: z.array(z.string()).default([]),
  dependsOnTaskIds: z.array(z.string()).default([]),
  subtasks: z.array(subtaskDtoSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TaskDto = z.infer<typeof taskDtoSchema>;

export const columnDtoSchema = z.object({
  id: z.string().min(1),
  name: trimmedNameSchema,
  category: workflowCategorySchema,
  tasks: z.array(taskDtoSchema),
});
export type ColumnDto = z.infer<typeof columnDtoSchema>;

export const boardDtoSchema = z.object({
  id: z.string().min(1),
  name: trimmedNameSchema,
  keyPrefix: z.string().min(1).max(12),
  revision: z.number().int().min(1),
  columns: z.array(columnDtoSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BoardDto = z.infer<typeof boardDtoSchema>;

export const boardsListResponseSchema = z.object({
  workspace: z.object({
    id: z.string().min(1),
    slug: z.string().min(1),
    name: z.string().min(1),
    role: z.enum(["owner", "editor", "viewer"]).optional(),
  }),
  boards: z.array(boardDtoSchema),
});
export type BoardsListResponse = z.infer<typeof boardsListResponseSchema>;

export const workspaceRoleSchema = z.enum(["owner", "editor", "viewer"]);
export type WorkspaceRoleDto = z.infer<typeof workspaceRoleSchema>;

export const actorTypeSchema = z.enum(["user", "agent", "system"]);
export type ActorTypeDto = z.infer<typeof actorTypeSchema>;

export const userDtoSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: trimmedNameSchema,
});
export type UserDto = z.infer<typeof userDtoSchema>;

export const workspaceSummaryDtoSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: trimmedNameSchema,
  role: workspaceRoleSchema,
  boardCount: z.number().int().min(0),
});
export type WorkspaceSummaryDto = z.infer<typeof workspaceSummaryDtoSchema>;

export const authSessionResponseSchema = z.object({
  user: userDtoSchema,
  workspaces: z.array(workspaceSummaryDtoSchema),
});
export type AuthSessionResponse = z.infer<typeof authSessionResponseSchema>;

export const authProvidersResponseSchema = z.object({
  google: z.object({
    enabled: z.boolean(),
    startPath: z.string().min(1),
  }),
});
export type AuthProvidersResponse = z.infer<typeof authProvidersResponseSchema>;

export const registerInputSchema = z.object({
  email: z.string().trim().email().max(254),
  name: trimmedNameSchema.max(120),
  password: z.string().min(8).max(128),
  workspaceName: trimmedNameSchema.max(120).optional(),
});
export type RegisterInput = z.infer<typeof registerInputSchema>;

export const loginInputSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginInputSchema>;

export const createWorkspaceInputSchema = z.object({
  name: trimmedNameSchema.max(120),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceInputSchema>;

export const memberDtoSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email(),
  name: trimmedNameSchema,
  role: workspaceRoleSchema,
  joinedAt: z.string(),
});
export type MemberDto = z.infer<typeof memberDtoSchema>;

export const updateMemberRoleInputSchema = z.object({
  role: workspaceRoleSchema,
});
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleInputSchema>;

export const invitationDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  email: z.string().email(),
  role: workspaceRoleSchema,
  invitedByName: z.string(),
  expiresAt: z.string(),
  acceptedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  createdAt: z.string(),
  status: z.enum(["pending", "accepted", "revoked", "expired"]),
});
export type InvitationDto = z.infer<typeof invitationDtoSchema>;

export const createInvitationInputSchema = z.object({
  email: z.string().trim().email().max(254),
  role: workspaceRoleSchema,
  expiresInHours: z.number().min(0.01).max(24 * 30).default(72),
});
export type CreateInvitationInput = z.infer<typeof createInvitationInputSchema>;

export const createInvitationResponseSchema = z.object({
  invitation: invitationDtoSchema,
  token: z.string().min(1),
});
export type CreateInvitationResponse = z.infer<
  typeof createInvitationResponseSchema
>;

export const acceptInvitationInputSchema = z.object({
  token: z.string().trim().min(1).max(256),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationInputSchema>;

export const acceptInvitationResponseSchema = z.object({
  workspace: workspaceSummaryDtoSchema,
});
export type AcceptInvitationResponse = z.infer<
  typeof acceptInvitationResponseSchema
>;

export const activityEventDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().nullable(),
  taskId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  actorType: actorTypeSchema,
  actorLabel: z.string(),
  entityType: z.string(),
  entityId: z.string(),
  action: z.string(),
  changes: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type ActivityEventDto = z.infer<typeof activityEventDtoSchema>;

export const activityListResponseSchema = z.object({
  events: z.array(activityEventDtoSchema),
});
export type ActivityListResponse = z.infer<typeof activityListResponseSchema>;

export const createBoardInputSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  name: trimmedNameSchema,
  keyPrefix: boardKeyPrefixSchema.optional(),
  columns: z
    .array(
      z.object({
        name: trimmedNameSchema,
        category: workflowCategorySchema.optional(),
      }),
    )
    .max(50)
    .refine((cols) => !hasDuplicateColumnNames(cols.map((c) => c.name)), {
      message: "Column names must be unique within a board.",
    }),
});
export type CreateBoardInput = z.infer<typeof createBoardInputSchema>;

export const updateBoardInputSchema = z.object({
  name: trimmedNameSchema,
  expectedBoardRevision: z.number().int().min(1),
  columns: z
    .array(
      z.object({
        id: z.string().min(1).optional(),
        name: trimmedNameSchema,
        category: workflowCategorySchema.optional(),
      }),
    )
    .max(50)
    .refine((cols) => !hasDuplicateColumnNames(cols.map((c) => c.name)), {
      message: "Column names must be unique within a board.",
    }),
});
export type UpdateBoardInput = z.infer<typeof updateBoardInputSchema>;

export const subtaskInputSchema = z.object({
  id: z.string().min(1).optional(),
  title: trimmedNameSchema,
  isCompleted: z.boolean().default(false),
});

export const createTaskInputSchema = z.object({
  columnId: z.string().min(1),
  title: trimmedNameSchema,
  description: z.string().max(20000).default(""),
  priority: taskPrioritySchema.optional(),
  acceptanceCriteria: z.array(trimmedNameSchema.max(500)).max(50).optional(),
  subtasks: z.array(subtaskInputSchema).max(200).default([]),
  expectedBoardRevision: z.number().int().min(1).optional(),
});
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;

export const updateTaskInputSchema = z.object({
  title: trimmedNameSchema.optional(),
  description: z.string().max(20000).optional(),
  priority: taskPrioritySchema.optional(),
  acceptanceCriteria: z.array(trimmedNameSchema.max(500)).max(50).optional(),
  columnId: z.string().min(1).optional(),
  subtasks: z.array(subtaskInputSchema).max(200).optional(),
  expectedBoardRevision: z.number().int().min(1),
});
export type UpdateTaskInput = z.infer<typeof updateTaskInputSchema>;

export const moveTaskInputSchema = z.object({
  targetColumnId: z.string().min(1),
  beforeTaskId: z.string().min(1).nullable(),
  expectedBoardRevision: z.number().int().min(1),
});
export type MoveTaskInput = z.infer<typeof moveTaskInputSchema>;

export const toggleSubtaskInputSchema = z.object({
  isCompleted: z.boolean(),
  expectedBoardRevision: z.number().int().min(1),
});
export type ToggleSubtaskInput = z.infer<typeof toggleSubtaskInputSchema>;

export const importBoardPayloadSchema = z.object({
  name: trimmedNameSchema,
  keyPrefix: boardKeyPrefixSchema.optional(),
  columns: z
    .array(
      z.object({
        name: trimmedNameSchema,
        category: workflowCategorySchema.optional(),
        tasks: z.array(
          z.object({
            title: trimmedNameSchema,
            description: z.string().max(20000).default(""),
            subtasks: z
              .array(
                z.object({
                  title: trimmedNameSchema,
                  isCompleted: z.boolean(),
                }),
              )
              .default([]),
          }),
        ),
      }),
    )
    .refine((cols) => !hasDuplicateColumnNames(cols.map((c) => c.name)), {
      message: "Column names must be unique within an imported board.",
    }),
});

export const importBoardsInputSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
  boards: z.array(importBoardPayloadSchema).min(1).max(50),
});
export type ImportBoardsInput = z.infer<typeof importBoardsInputSchema>;

export const importBoardsResponseSchema = z.object({
  duplicate: z.boolean(),
  boards: z.array(boardDtoSchema),
});
export type ImportBoardsResponse = z.infer<typeof importBoardsResponseSchema>;

export const conflictErrorSchema = z.object({
  statusCode: z.literal(409),
  error: z.literal("Conflict"),
  message: z.string(),
  latestRevision: z.number().int().min(1),
  board: boardDtoSchema,
});
export type ConflictErrorPayload = z.infer<typeof conflictErrorSchema>;

// --- Phase 3: AI Task Refinement & Brief Import ---

export const aiUsageMetricsSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  latencyMs: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  attempts: z.number().int().min(1),
});
export type AiUsageMetrics = z.infer<typeof aiUsageMetricsSchema>;

export const refineTaskInputSchema = z.object({
  instruction: z.string().trim().max(1000).optional(),
});
export type RefineTaskInput = z.infer<typeof refineTaskInputSchema>;

export const refineTaskProposalSchema = z.object({
  description: z.string().trim().min(1).max(20000),
  subtasks: z
    .array(
      z.object({
        title: trimmedNameSchema,
      }),
    )
    .max(30),
  acceptanceCriteria: z.array(trimmedNameSchema.max(500)).min(1).max(20),
  rationale: z.string().trim().max(2000).default(""),
});
export type RefineTaskProposal = z.infer<typeof refineTaskProposalSchema>;

export const refineTaskResponseSchema = z.object({
  taskId: z.string().min(1),
  boardRevision: z.number().int().min(1),
  original: z.object({
    title: trimmedNameSchema,
    description: z.string().max(20000),
    subtasks: z.array(subtaskDtoSchema),
    acceptanceCriteria: z.array(z.string()),
  }),
  proposal: refineTaskProposalSchema,
  usage: aiUsageMetricsSchema,
});
export type RefineTaskResponse = z.infer<typeof refineTaskResponseSchema>;

export const briefSectionSchema = z.object({
  sourceId: z.string().min(1).max(80),
  heading: trimmedNameSchema,
  level: z.number().int().min(1).max(6),
  content: z.string().max(25000),
  order: z.number().int().min(0),
});
export type BriefSection = z.infer<typeof briefSectionSchema>;

export const draftIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/, "draftId must be alphanumeric, dashes, or underscores.");

export const draftTaskProposalSchema = z.object({
  draftId: draftIdSchema,
  title: trimmedNameSchema,
  description: z.string().max(10000).default(""),
  columnCategory: workflowCategorySchema.default("todo"),
  subtasks: z
    .array(
      z.object({
        title: trimmedNameSchema,
      }),
    )
    .max(30)
    .default([]),
  acceptanceCriteria: z.array(trimmedNameSchema.max(500)).max(20).default([]),
  sourceIds: z.array(z.string().min(1).max(80)).max(20).default([]),
  dependsOn: z.array(draftIdSchema).max(20).default([]),
  inferred: z.boolean().default(false),
  possibleDuplicateOf: z.string().min(1).max(80).nullable().default(null),
});
export type DraftTaskProposal = z.infer<typeof draftTaskProposalSchema>;

export const draftValidationIssueSchema = z.object({
  code: z.enum([
    "unknown_dependency",
    "self_dependency",
    "dependency_cycle",
    "duplicate_draft_id",
    "unknown_source_id",
  ]),
  draftId: z.string().min(1),
  targetId: z.string().min(1).optional(),
  cycle: z.array(z.string().min(1)).optional(),
  message: z.string().min(1),
});
export type DraftValidationIssue = z.infer<typeof draftValidationIssueSchema>;

export const briefValidationResultSchema = z.object({
  valid: z.boolean(),
  issues: z.array(draftValidationIssueSchema),
  topologicalOrder: z.array(z.string()),
});
export type BriefValidationResult = z.infer<typeof briefValidationResultSchema>;

export const briefCoverageMetricsSchema = z.object({
  totalSections: z.number().int().min(0),
  coveredSectionIds: z.array(z.string()),
  uncoveredSectionIds: z.array(z.string()),
  coverageRatio: z.number().min(0).max(1),
  totalDraftTasks: z.number().int().min(0),
  inferredTaskCount: z.number().int().min(0),
  duplicateFlagCount: z.number().int().min(0),
});
export type BriefCoverageMetrics = z.infer<typeof briefCoverageMetricsSchema>;

export const briefProposalInputSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  boardName: trimmedNameSchema.max(120).optional(),
  markdown: z.string().trim().min(10).max(50000),
  existingBoardId: z.string().min(1).optional(),
});
export type BriefProposalInput = z.infer<typeof briefProposalInputSchema>;

export const briefProposalModelOutputSchema = z.object({
  boardName: trimmedNameSchema.max(120),
  columns: z
    .array(
      z.object({
        name: trimmedNameSchema,
        category: workflowCategorySchema,
      }),
    )
    .min(1)
    .max(20)
    .refine((cols) => !hasDuplicateColumnNames(cols.map((c) => c.name)), {
      message: "Column names must be unique within a board.",
    }),
  tasks: z.array(draftTaskProposalSchema).min(1).max(100),
});
export type BriefProposalModelOutput = z.infer<
  typeof briefProposalModelOutputSchema
>;

export const briefProposalResponseSchema = z.object({
  boardName: trimmedNameSchema.max(120),
  columns: z.array(
    z.object({
      name: trimmedNameSchema,
      category: workflowCategorySchema,
    }),
  ),
  sections: z.array(briefSectionSchema),
  tasks: z.array(draftTaskProposalSchema),
  validation: briefValidationResultSchema,
  coverage: briefCoverageMetricsSchema,
  usage: aiUsageMetricsSchema,
});
export type BriefProposalResponse = z.infer<typeof briefProposalResponseSchema>;

export const validateBriefDraftInputSchema = z.object({
  sections: z.array(briefSectionSchema).max(200),
  tasks: z.array(draftTaskProposalSchema).max(100),
});
export type ValidateBriefDraftInput = z.infer<
  typeof validateBriefDraftInputSchema
>;

export const validateBriefDraftResponseSchema = z.object({
  validation: briefValidationResultSchema,
  coverage: briefCoverageMetricsSchema,
});
export type ValidateBriefDraftResponse = z.infer<
  typeof validateBriefDraftResponseSchema
>;

export const commitBriefBoardInputSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  idempotencyKey: z.string().trim().min(1).max(128),
  boardName: trimmedNameSchema.max(120),
  keyPrefix: boardKeyPrefixSchema.optional(),
  columns: z
    .array(
      z.object({
        name: trimmedNameSchema,
        category: workflowCategorySchema,
      }),
    )
    .min(1)
    .max(20)
    .refine((cols) => !hasDuplicateColumnNames(cols.map((c) => c.name)), {
      message: "Column names must be unique within a board.",
    }),
  sections: z.array(briefSectionSchema).max(200).default([]),
  tasks: z.array(draftTaskProposalSchema).min(1).max(100),
});
export type CommitBriefBoardInput = z.infer<typeof commitBriefBoardInputSchema>;

export const commitBriefBoardResponseSchema = z.object({
  duplicate: z.boolean(),
  board: boardDtoSchema,
  createdTaskCount: z.number().int().min(0),
  dependencyCount: z.number().int().min(0),
});
export type CommitBriefBoardResponse = z.infer<
  typeof commitBriefBoardResponseSchema
>;

export const aiRunDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().nullable(),
  taskId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  operation: z.string(),
  provider: z.string(),
  model: z.string(),
  promptVersion: z.string(),
  status: z.string(),
  latencyMs: z.number().int().min(0),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  estimatedCostUsd: z.number().min(0),
  metrics: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type AiRunDto = z.infer<typeof aiRunDtoSchema>;

export const aiRunsListResponseSchema = z.object({
  runs: z.array(aiRunDtoSchema),
});
export type AiRunsListResponse = z.infer<typeof aiRunsListResponseSchema>;

// --- Phase 4: Agent Tokens, Task Comments, Claiming & MCP Workflow ---

export const agentScopeSchema = z.enum([
  "board:read",
  "task:read",
  "task:claim",
  "task:comment",
  "task:submit_review",
  "task:write",
]);
export type AgentScopeDto = z.infer<typeof agentScopeSchema>;

export const agentTokenDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  ownerName: z.string(),
  name: trimmedNameSchema,
  tokenPrefix: z.string().min(1),
  scopes: z.array(agentScopeSchema),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
  status: z.enum(["active", "revoked", "expired"]),
});
export type AgentTokenDto = z.infer<typeof agentTokenDtoSchema>;

export const createAgentTokenInputSchema = z.object({
  name: trimmedNameSchema.max(120),
  scopes: z.array(agentScopeSchema).min(1).max(10),
  expiresInDays: z.number().min(1).max(365).nullable().optional(),
});
export type CreateAgentTokenInput = z.infer<typeof createAgentTokenInputSchema>;

export const createAgentTokenResponseSchema = z.object({
  agentToken: agentTokenDtoSchema,
  token: z.string().min(1),
});
export type CreateAgentTokenResponse = z.infer<
  typeof createAgentTokenResponseSchema
>;

export const taskCommentDtoSchema = z.object({
  id: z.string().min(1),
  boardId: z.string().min(1),
  taskId: z.string().min(1),
  authorUserId: z.string().nullable(),
  authorType: actorTypeSchema,
  authorLabel: z.string(),
  body: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).nullable().default(null),
  createdAt: z.string(),
});
export type TaskCommentDto = z.infer<typeof taskCommentDtoSchema>;

export const addTaskCommentInputSchema = z.object({
  body: z.string().trim().min(1).max(10000),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type AddTaskCommentInput = z.infer<typeof addTaskCommentInputSchema>;

export const taskDependencySummarySchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  title: trimmedNameSchema,
  columnId: z.string().min(1),
  columnName: trimmedNameSchema,
  columnCategory: workflowCategorySchema,
  isDone: z.boolean(),
});
export type TaskDependencySummaryDto = z.infer<
  typeof taskDependencySummarySchema
>;

export const taskDependenciesResponseSchema = z.object({
  taskId: z.string().min(1),
  taskKey: z.string().min(1),
  isBlocked: z.boolean(),
  blockedBy: z.array(taskDependencySummarySchema),
  dependencies: z.array(taskDependencySummarySchema),
  dependents: z.array(taskDependencySummarySchema),
});
export type TaskDependenciesResponse = z.infer<
  typeof taskDependenciesResponseSchema
>;

export const taskDetailDtoSchema = taskDtoSchema.extend({
  boardId: z.string().min(1),
  boardName: trimmedNameSchema,
  boardRevision: z.number().int().min(1),
  columnId: z.string().min(1),
  columnName: trimmedNameSchema,
  columnCategory: workflowCategorySchema,
  isBlocked: z.boolean(),
  dependencies: z.array(taskDependencySummarySchema),
  comments: z.array(taskCommentDtoSchema),
});
export type TaskDetailDto = z.infer<typeof taskDetailDtoSchema>;

export const nextTaskResponseSchema = z.object({
  boardId: z.string().min(1),
  boardRevision: z.number().int().min(1),
  eligibleCount: z.number().int().min(0),
  task: taskDetailDtoSchema.nullable(),
});
export type NextTaskResponse = z.infer<typeof nextTaskResponseSchema>;

export const claimTaskInputSchema = z.object({
  agentName: trimmedNameSchema.max(120).optional(),
  expectedBoardRevision: z.number().int().min(1).optional(),
});
export type ClaimTaskInput = z.infer<typeof claimTaskInputSchema>;

export const claimTaskResponseSchema = z.object({
  task: taskDetailDtoSchema,
  board: boardDtoSchema,
});
export type ClaimTaskResponse = z.infer<typeof claimTaskResponseSchema>;

export const submitForReviewInputSchema = z.object({
  summary: z.string().trim().min(1).max(10000),
  testsRun: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  evidence: z.array(z.string().trim().min(1).max(2000)).max(50).default([]),
  expectedBoardRevision: z.number().int().min(1).optional(),
});
export type SubmitForReviewInput = z.infer<typeof submitForReviewInputSchema>;

export const submitForReviewResponseSchema = z.object({
  task: taskDetailDtoSchema,
  comment: taskCommentDtoSchema,
  board: boardDtoSchema,
});
export type SubmitForReviewResponse = z.infer<
  typeof submitForReviewResponseSchema
>;

// ============================================================================
// Phase 5: Real-Time Collaboration & Project History (Socket.IO)
// ============================================================================

export const REALTIME_EVENTS = {
  BOARD_SUBSCRIBE: "board:subscribe",
  BOARD_UNSUBSCRIBE: "board:unsubscribe",
  WORKSPACE_SUBSCRIBE: "workspace:subscribe",
  BOARD_EVENT: "board:event",
  WORKSPACE_EVENT: "workspace:event",
  ACCESS_REVOKED: "access:revoked",
} as const;

export const realtimeBoardEventPayloadSchema = z.object({
  board: boardDtoSchema.optional(),
  deletedBoardId: z.string().min(1).optional(),
  comment: taskCommentDtoSchema.optional(),
  activityEvent: activityEventDtoSchema.optional(),
});

export const realtimeBoardEventSchema = z.object({
  eventId: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().min(1),
  boardRevision: z.number().int().min(1).nullable(),
  action: z.string().min(1),
  actorType: actorTypeSchema,
  actorLabel: z.string().min(1),
  createdAt: z.string(),
  payload: realtimeBoardEventPayloadSchema,
});
export type RealtimeBoardEventDto = z.infer<typeof realtimeBoardEventSchema>;

export const realtimeAccessRevokedSchema = z.object({
  workspaceId: z.string().min(1),
  userId: z.string().min(1),
  reason: z.enum(["membership_removed", "role_changed"]),
  role: workspaceRoleSchema.optional(),
});
export type RealtimeAccessRevokedDto = z.infer<
  typeof realtimeAccessRevokedSchema
>;

export const realtimeSubscribeAckSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    boardId: z.string().min(1).optional(),
    workspaceId: z.string().min(1).optional(),
    boardRevision: z.number().int().min(1).optional(),
  }),
  z.object({
    ok: z.literal(false),
    status: z.number().int(),
    error: z.string().min(1),
  }),
]);
export type RealtimeSubscribeAckDto = z.infer<
  typeof realtimeSubscribeAckSchema
>;

// ============================================================================
// Phase 6: Project Memory with RAG (pgvector + tsvector)
// ============================================================================

export const documentVisibilitySchema = z.enum([
  "board",
  "workspace",
  "private",
]);
export type DocumentVisibilityDto = z.infer<typeof documentVisibilitySchema>;

export const documentSourceTypeSchema = z.enum([
  "markdown",
  "brief",
  "adr",
  "notes",
]);
export type DocumentSourceTypeDto = z.infer<typeof documentSourceTypeSchema>;

export const retrievalModeSchema = z.enum(["hybrid", "keyword", "vector"]);
export type RetrievalModeDto = z.infer<typeof retrievalModeSchema>;

export const documentDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().nullable(),
  createdByUserId: z.string().nullable(),
  title: trimmedNameSchema.max(200),
  sourceType: documentSourceTypeSchema,
  visibility: documentVisibilitySchema,
  content: z.string(),
  contentHash: z.string().min(1),
  version: z.number().int().min(1),
  embeddingModel: z.string().min(1),
  sectionCount: z.number().int().min(0),
  chunkCount: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentDto = z.infer<typeof documentDtoSchema>;

export const createDocumentInputSchema = z.object({
  title: trimmedNameSchema.max(200),
  content: z.string().trim().min(1).max(100_000),
  sourceType: documentSourceTypeSchema.default("markdown"),
  visibility: documentVisibilitySchema.default("board"),
});
export type CreateDocumentInput = z.infer<typeof createDocumentInputSchema>;

export const updateDocumentInputSchema = z.object({
  title: trimmedNameSchema.max(200).optional(),
  content: z.string().trim().min(1).max(100_000).optional(),
  sourceType: documentSourceTypeSchema.optional(),
  visibility: documentVisibilitySchema.optional(),
});
export type UpdateDocumentInput = z.infer<typeof updateDocumentInputSchema>;

export const indexDocumentResponseSchema = z.object({
  document: documentDtoSchema,
  unchanged: z.boolean(),
  reusedChunks: z.number().int().min(0),
  reindexedChunks: z.number().int().min(0),
});
export type IndexDocumentResponse = z.infer<typeof indexDocumentResponseSchema>;

export const documentCitationSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("document"),
  documentId: z.string().min(1),
  documentTitle: z.string().min(1),
  documentVersion: z.number().int().min(1),
  visibility: documentVisibilitySchema,
  sectionHeading: z.string().min(1),
  anchor: z.string().min(1),
  excerpt: z.string().min(1),
  score: z.number(),
  ftsScore: z.number(),
  vectorScore: z.number(),
  url: z.string().min(1),
});
export type DocumentCitationDto = z.infer<typeof documentCitationSchema>;

export const taskCitationSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("task"),
  taskId: z.string().min(1),
  taskKey: z.string().min(1),
  title: z.string().min(1),
  columnName: z.string().min(1),
  columnCategory: workflowCategorySchema,
  priority: taskPrioritySchema,
  url: z.string().min(1),
});
export type TaskCitationDto = z.infer<typeof taskCitationSchema>;

export const knowledgeCitationSchema = z.discriminatedUnion("kind", [
  documentCitationSchema,
  taskCitationSchema,
]);
export type KnowledgeCitationDto = z.infer<typeof knowledgeCitationSchema>;

export const searchKnowledgeInputSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  limit: z.number().int().min(1).max(20).default(5),
  mode: retrievalModeSchema.default("hybrid"),
});
export type SearchKnowledgeInput = z.infer<typeof searchKnowledgeInputSchema>;

export const searchKnowledgeResponseSchema = z.object({
  boardId: z.string().min(1),
  query: z.string(),
  mode: retrievalModeSchema,
  embeddingModel: z.string(),
  results: z.array(documentCitationSchema),
});
export type SearchKnowledgeResponse = z.infer<
  typeof searchKnowledgeResponseSchema
>;

export const askBoardInputSchema = z.object({
  question: z.string().trim().min(2).max(2000),
  limit: z.number().int().min(1).max(10).default(4),
});
export type AskBoardInput = z.infer<typeof askBoardInputSchema>;

export const askBoardResponseSchema = z.object({
  boardId: z.string().min(1),
  question: z.string(),
  route: z.enum(["sql", "rag", "hybrid"]),
  abstained: z.boolean(),
  answer: z.string(),
  citations: z.array(knowledgeCitationSchema),
  usage: aiUsageMetricsSchema,
});
export type AskBoardResponse = z.infer<typeof askBoardResponseSchema>;

// --- Phase 8: AI Sprint Planner & Automated Summaries ---

export const sprintProposalStatusSchema = z.enum([
  "pending",
  "applied",
  "expired",
  "rejected",
]);
export type SprintProposalStatusDto = z.infer<
  typeof sprintProposalStatusSchema
>;

export const sprintProposalItemKindSchema = z.enum([
  "create_task",
  "move_task",
  "update_priority",
  "add_dependency",
]);
export type SprintProposalItemKindDto = z.infer<
  typeof sprintProposalItemKindSchema
>;

export const sprintProposalDiffStateSchema = z.object({
  columnId: z.string().optional(),
  columnName: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  priority: taskPrioritySchema.optional(),
  subtasks: z.array(z.string()).optional(),
  acceptanceCriteria: z.array(z.string()).optional(),
  dependsOnRefs: z.array(z.string()).optional(),
});
export type SprintProposalDiffStateDto = z.infer<
  typeof sprintProposalDiffStateSchema
>;

export const sprintProposalItemSchema = z.object({
  itemId: z.string().min(1),
  kind: sprintProposalItemKindSchema,
  summary: z.string().min(1),
  rationale: z.string().min(1),
  taskId: z.string().min(1).optional(),
  taskKey: z.string().min(1).optional(),
  draftKey: z.string().min(1).optional(),
  targetColumnId: z.string().min(1).optional(),
  targetColumnName: z.string().min(1).optional(),
  dependsOnRefs: z.array(z.string().min(1)).default([]),
  inferred: z.boolean().default(false),
  before: sprintProposalDiffStateSchema,
  after: sprintProposalDiffStateSchema,
});
export type SprintProposalItemDto = z.infer<typeof sprintProposalItemSchema>;

export const sprintProposalValidationSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  cycles: z.array(z.array(z.string())),
  topologicalOrder: z.array(z.string()),
});
export type SprintProposalValidationDto = z.infer<
  typeof sprintProposalValidationSchema
>;

export const sprintProposalScopeSchema = z.object({
  maxNewTasks: z.number().int().min(0).max(10).default(3),
  maxMoves: z.number().int().min(0).max(10).default(4),
  includeDependencyLinks: z.boolean().default(true),
  expiresInHours: z.number().int().min(1).max(168).default(24),
});
export type SprintProposalScopeDto = z.infer<typeof sprintProposalScopeSchema>;

export const createSprintProposalInputSchema = z.object({
  goal: z.string().trim().min(3).max(500),
  scope: sprintProposalScopeSchema.partial().optional(),
});
export type CreateSprintProposalInput = z.infer<
  typeof createSprintProposalInputSchema
>;

export const sprintProposalDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().min(1),
  createdByUserId: z.string().nullable(),
  baseBoardRevision: z.number().int().min(1),
  goal: z.string(),
  scope: sprintProposalScopeSchema,
  status: sprintProposalStatusSchema,
  items: z.array(sprintProposalItemSchema),
  validation: sprintProposalValidationSchema,
  appliedItemIds: z.array(z.string()),
  expiresAt: z.string().min(1),
  appliedAt: z.string().nullable(),
  appliedBoardRevision: z.number().int().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type SprintProposalDto = z.infer<typeof sprintProposalDtoSchema>;

export const validateSprintProposalSubsetInputSchema = z.object({
  approvedItemIds: z.array(z.string().min(1)),
});
export type ValidateSprintProposalSubsetInput = z.infer<
  typeof validateSprintProposalSubsetInputSchema
>;

export const validateSprintProposalSubsetResponseSchema = z.object({
  proposalId: z.string().min(1),
  boardRevision: z.number().int().min(1),
  staleRevision: z.boolean(),
  expired: z.boolean(),
  validation: sprintProposalValidationSchema,
});
export type ValidateSprintProposalSubsetResponse = z.infer<
  typeof validateSprintProposalSubsetResponseSchema
>;

export const applySprintProposalInputSchema = z.object({
  approvedItemIds: z.array(z.string().min(1)).min(1),
  expectedBoardRevision: z.number().int().min(1).optional(),
});
export type ApplySprintProposalInput = z.infer<
  typeof applySprintProposalInputSchema
>;

export const applySprintProposalResponseSchema = z.object({
  proposal: sprintProposalDtoSchema,
  board: boardDtoSchema,
  createdTaskIds: z.array(z.string()),
});
export type ApplySprintProposalResponse = z.infer<
  typeof applySprintProposalResponseSchema
>;

export const boardSummaryKindSchema = z.enum(["standup", "weekly"]);
export type BoardSummaryKindDto = z.infer<typeof boardSummaryKindSchema>;

export const generateBoardSummaryInputSchema = z.object({
  kind: boardSummaryKindSchema,
});
export type GenerateBoardSummaryInput = z.infer<
  typeof generateBoardSummaryInputSchema
>;

export const stateDurationMetricSchema = z.object({
  category: workflowCategorySchema,
  taskCount: z.number().int().min(0),
  avgHoursInState: z.number().min(0),
  maxHoursInState: z.number().min(0),
});
export type StateDurationMetricDto = z.infer<typeof stateDurationMetricSchema>;

export const stalledTaskMetricSchema = z.object({
  taskId: z.string().min(1),
  taskKey: z.string().min(1),
  title: z.string().min(1),
  columnName: z.string().min(1),
  columnCategory: workflowCategorySchema,
  hoursInState: z.number().min(0),
  url: z.string().min(1),
});
export type StalledTaskMetricDto = z.infer<typeof stalledTaskMetricSchema>;

export const boardSummaryMetricsSchema = z.object({
  totalTasks: z.number().int().min(0),
  columnCounts: z.array(
    z.object({
      columnId: z.string().min(1),
      name: z.string().min(1),
      category: workflowCategorySchema,
      count: z.number().int().min(0),
    }),
  ),
  completedInPeriod: z.number().int().min(0),
  createdInPeriod: z.number().int().min(0),
  movedToReviewInPeriod: z.number().int().min(0),
  inProgressCount: z.number().int().min(0),
  inReviewCount: z.number().int().min(0),
  blockedCount: z.number().int().min(0),
  humanActivityCount: z.number().int().min(0),
  agentActivityCount: z.number().int().min(0),
  stateDurations: z.array(stateDurationMetricSchema),
  longestStalledTasks: z.array(stalledTaskMetricSchema),
});
export type BoardSummaryMetricsDto = z.infer<typeof boardSummaryMetricsSchema>;

export const boardSummaryDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().min(1),
  createdByUserId: z.string().nullable(),
  kind: boardSummaryKindSchema,
  trigger: z.enum(["on_demand", "scheduled"]),
  periodStart: z.string().min(1),
  periodEnd: z.string().min(1),
  boardRevision: z.number().int().min(1),
  metrics: boardSummaryMetricsSchema,
  narrative: z.string(),
  citations: z.array(taskCitationSchema),
  createdAt: z.string().min(1),
});
export type BoardSummaryDto = z.infer<typeof boardSummaryDtoSchema>;

export const summaryScheduleDtoSchema = z.object({
  boardId: z.string().min(1),
  standupEnabled: z.boolean(),
  weeklyEnabled: z.boolean(),
  standupHourUtc: z.number().int().min(0).max(23),
  weeklyDayUtc: z.number().int().min(0).max(6),
  weeklyHourUtc: z.number().int().min(0).max(23),
  lastStandupAt: z.string().nullable(),
  lastWeeklyAt: z.string().nullable(),
});
export type SummaryScheduleDto = z.infer<typeof summaryScheduleDtoSchema>;

export const updateSummaryScheduleInputSchema = z.object({
  standupEnabled: z.boolean().optional(),
  weeklyEnabled: z.boolean().optional(),
  standupHourUtc: z.number().int().min(0).max(23).optional(),
  weeklyDayUtc: z.number().int().min(0).max(6).optional(),
  weeklyHourUtc: z.number().int().min(0).max(23).optional(),
});
export type UpdateSummaryScheduleInput = z.infer<
  typeof updateSummaryScheduleInputSchema
>;

export const boardSummariesResponseSchema = z.object({
  summaries: z.array(boardSummaryDtoSchema),
  schedule: summaryScheduleDtoSchema,
});
export type BoardSummariesResponse = z.infer<
  typeof boardSummariesResponseSchema
>;

// --- Phase 9: GitHub App Integration ---

export const githubLinkKindSchema = z.enum([
  "pull_request",
  "commit",
  "check_run",
]);
export type GitHubLinkKindDto = z.infer<typeof githubLinkKindSchema>;

export const githubDiffJobStatusSchema = z.enum([
  "queued",
  "processing",
  "completed",
  "failed",
]);
export type GitHubDiffJobStatusDto = z.infer<typeof githubDiffJobStatusSchema>;

export const upsertGitHubRepoLinkInputSchema = z.object({
  installationId: z.string().trim().min(1).max(64),
  repositoryId: z.string().trim().min(1).max(64),
  owner: z.string().trim().min(1).max(120),
  repo: z.string().trim().min(1).max(120),
  webhookSecret: z.string().trim().min(12).max(200).optional(),
  autoMoveToReview: z.boolean().default(true),
  summarizeDiffs: z.boolean().default(true),
});
export type UpsertGitHubRepoLinkInput = z.infer<
  typeof upsertGitHubRepoLinkInputSchema
>;

export const githubRepoLinkDtoSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  boardId: z.string().min(1),
  installationId: z.string().min(1),
  repositoryId: z.string().min(1),
  owner: z.string().min(1),
  repo: z.string().min(1),
  fullName: z.string().min(1),
  autoMoveToReview: z.boolean(),
  summarizeDiffs: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type GitHubRepoLinkDto = z.infer<typeof githubRepoLinkDtoSchema>;

export const upsertGitHubRepoLinkResponseSchema = z.object({
  link: githubRepoLinkDtoSchema,
  webhookSecret: z.string().min(1).optional(),
  webhookPath: z.string().min(1),
});
export type UpsertGitHubRepoLinkResponse = z.infer<
  typeof upsertGitHubRepoLinkResponseSchema
>;

export const githubWebhookDeliveryDtoSchema = z.object({
  id: z.string().min(1),
  deliveryId: z.string().min(1),
  eventName: z.string().min(1),
  repositoryId: z.string().nullable(),
  boardId: z.string().nullable(),
  status: z.string().min(1),
  resultSummary: z.record(z.string(), z.unknown()),
  receivedAt: z.string().min(1),
  processedAt: z.string().nullable(),
});
export type GitHubWebhookDeliveryDto = z.infer<
  typeof githubWebhookDeliveryDtoSchema
>;

export const githubTaskLinkDtoSchema = z.object({
  id: z.string().min(1),
  taskId: z.string().min(1),
  kind: githubLinkKindSchema,
  externalId: z.string().min(1),
  number: z.number().int().nullable(),
  title: z.string().min(1),
  url: z.string().min(1),
  state: z.string().min(1),
  headSha: z.string().nullable(),
  branch: z.string().nullable(),
  authorLogin: z.string().nullable(),
  checkConclusion: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type GitHubTaskLinkDto = z.infer<typeof githubTaskLinkDtoSchema>;

export const githubDiffFileInputSchema = z.object({
  filename: z.string().min(1),
  status: z.string().optional(),
  additions: z.number().int().min(0).optional(),
  deletions: z.number().int().min(0).optional(),
  patch: z.string().optional(),
});
export type GitHubDiffFileInput = z.infer<typeof githubDiffFileInputSchema>;

export const diffCriterionAssessmentSchema = z.object({
  criterion: z.string().min(1),
  status: z.enum(["addressed", "partial", "unverified"]),
  evidence: z.string().min(1),
});
export type DiffCriterionAssessmentDto = z.infer<
  typeof diffCriterionAssessmentSchema
>;

export const githubDiffJobDtoSchema = z.object({
  id: z.string().min(1),
  boardId: z.string().min(1),
  taskId: z.string().min(1),
  prNumber: z.number().int().min(1),
  commitSha: z.string().min(1),
  status: githubDiffJobStatusSchema,
  summary: z.string().nullable(),
  criteriaChecklist: z.array(diffCriterionAssessmentSchema),
  omittedFiles: z.array(z.string()),
  omissionReason: z.string().nullable(),
  errorMessage: z.string().nullable(),
  queuedAt: z.string().min(1),
  completedAt: z.string().nullable(),
});
export type GitHubDiffJobDto = z.infer<typeof githubDiffJobDtoSchema>;

export const boardGitHubIntegrationResponseSchema = z.object({
  link: githubRepoLinkDtoSchema.nullable(),
  webhookPath: z.string().min(1),
  deliveries: z.array(githubWebhookDeliveryDtoSchema),
  diffJobs: z.array(githubDiffJobDtoSchema),
});
export type BoardGitHubIntegrationResponse = z.infer<
  typeof boardGitHubIntegrationResponseSchema
>;

export const taskGitHubActivityResponseSchema = z.object({
  taskId: z.string().min(1),
  links: z.array(githubTaskLinkDtoSchema),
  diffJobs: z.array(githubDiffJobDtoSchema),
});
export type TaskGitHubActivityResponse = z.infer<
  typeof taskGitHubActivityResponseSchema
>;
