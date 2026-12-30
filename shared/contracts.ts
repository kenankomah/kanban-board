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
  }),
  boards: z.array(boardDtoSchema),
});
export type BoardsListResponse = z.infer<typeof boardsListResponseSchema>;

export const createBoardInputSchema = z.object({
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
