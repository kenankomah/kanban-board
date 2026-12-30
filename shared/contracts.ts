import { z } from "zod";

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

export const taskDtoSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  title: trimmedNameSchema,
  description: z.string().max(20000),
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
  subtasks: z.array(subtaskInputSchema).max(200).default([]),
  expectedBoardRevision: z.number().int().min(1).optional(),
});
export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;

export const updateTaskInputSchema = z.object({
  title: trimmedNameSchema.optional(),
  description: z.string().max(20000).optional(),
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
