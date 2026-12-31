import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ActorType,
  BoardSummaryKind,
  SprintProposalStatus,
  TaskPriority,
  WorkflowCategory as PrismaWorkflowCategory,
  type BoardSummary,
  type Prisma,
  type SprintProposal,
  type SummarySchedule,
} from "@prisma/client";
import {
  sprintProposalItemSchema,
  sprintProposalScopeSchema,
  sprintProposalValidationSchema,
  type ApplySprintProposalInput,
  type ApplySprintProposalResponse,
  type BoardSummariesResponse,
  type BoardSummaryDto,
  type BoardSummaryKindDto,
  type BoardSummaryMetricsDto,
  type CreateSprintProposalInput,
  type SprintProposalDto,
  type SprintProposalItemDto,
  type SprintProposalScopeDto,
  type SprintProposalStatusDto,
  type SprintProposalValidationDto,
  type StalledTaskMetricDto,
  type StateDurationMetricDto,
  type SummaryScheduleDto,
  type TaskCitationDto,
  type TaskPriorityDto,
  type UpdateSummaryScheduleInput,
  type ValidateSprintProposalSubsetInput,
  type ValidateSprintProposalSubsetResponse,
  type WorkflowCategory,
} from "../../../shared/contracts";
import {
  validateSprintProposal,
  type PlannerBoardSnapshot,
} from "../../../shared/sprint-planner";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  type AuthenticatedActor,
} from "../auth/policies";
import {
  boardInclude,
  fromPrismaCategory,
  fromPrismaPriority,
  serializeBoard,
  toPrismaPriority,
  type BoardWithRelations,
} from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";

type DbClient = PrismaService | Prisma.TransactionClient;

async function loadRawBoardOrThrow(
  db: DbClient,
  boardId: string,
): Promise<BoardWithRelations> {
  const board = await db.board.findUnique({
    where: { id: boardId },
    include: boardInclude,
  });
  if (!board) {
    throw new NotFoundException(`Board "${boardId}" was not found.`);
  }
  return board;
}

const PLANNER_PROMPT_VERSION = "sprint-planner-v1";

function toPlannerSnapshot(board: BoardWithRelations): PlannerBoardSnapshot {
  return {
    id: board.id,
    revision: board.revision,
    columns: board.columns.map((col) => ({
      id: col.id,
      name: col.name,
      category: fromPrismaCategory(col.category),
      tasks: col.tasks.map((t) => ({
        id: t.id,
        key: t.taskKey,
        title: t.title,
        priority: fromPrismaPriority(t.priority),
        dependsOnTaskIds: t.dependencies.map((d) => d.dependsOnTaskId),
      })),
    })),
  };
}

function fromProposalStatus(
  status: SprintProposalStatus,
  expiresAt: Date,
  now = new Date(),
): SprintProposalStatusDto {
  if (status === SprintProposalStatus.PENDING && expiresAt <= now) {
    return "expired";
  }
  switch (status) {
    case SprintProposalStatus.APPLIED:
      return "applied";
    case SprintProposalStatus.EXPIRED:
      return "expired";
    case SprintProposalStatus.REJECTED:
      return "rejected";
    default:
      return "pending";
  }
}

function serializeProposal(
  row: SprintProposal,
  now = new Date(),
): SprintProposalDto {
  const scope = sprintProposalScopeSchema.parse(row.scope ?? {});
  const items = sprintProposalItemSchema.array().parse(row.items ?? []);
  const validation = sprintProposalValidationSchema.parse(row.validation);
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    boardId: row.boardId,
    createdByUserId: row.createdByUserId,
    baseBoardRevision: row.baseBoardRevision,
    goal: row.goal,
    scope,
    status: fromProposalStatus(row.status, row.expiresAt, now),
    items,
    validation,
    appliedItemIds: row.appliedItemIds,
    expiresAt: row.expiresAt.toISOString(),
    appliedAt: row.appliedAt ? row.appliedAt.toISOString() : null,
    appliedBoardRevision: row.appliedBoardRevision,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeSummary(row: BoardSummary): BoardSummaryDto {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    boardId: row.boardId,
    createdByUserId: row.createdByUserId,
    kind: row.kind === BoardSummaryKind.WEEKLY ? "weekly" : "standup",
    trigger: row.trigger === "scheduled" ? "scheduled" : "on_demand",
    periodStart: row.periodStart.toISOString(),
    periodEnd: row.periodEnd.toISOString(),
    boardRevision: row.boardRevision,
    metrics: row.metrics as unknown as BoardSummaryMetricsDto,
    narrative: row.narrative,
    citations: (row.citations as unknown as TaskCitationDto[]) ?? [],
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeSchedule(
  boardId: string,
  row: SummarySchedule | null,
): SummaryScheduleDto {
  return {
    boardId,
    standupEnabled: row?.standupEnabled ?? false,
    weeklyEnabled: row?.weeklyEnabled ?? false,
    standupHourUtc: row?.standupHourUtc ?? 9,
    weeklyDayUtc: row?.weeklyDayUtc ?? 1,
    weeklyHourUtc: row?.weeklyHourUtc ?? 9,
    lastStandupAt: row?.lastStandupAt ? row.lastStandupAt.toISOString() : null,
    lastWeeklyAt: row?.lastWeeklyAt ? row.lastWeeklyAt.toISOString() : null,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function cleanGoalHeadline(goal: string): string {
  const trimmed = goal.trim().replace(/\s+/g, " ");
  if (trimmed.length <= 72) return trimmed;
  return `${trimmed.slice(0, 69).trim()}...`;
}

function buildDeterministicSprintItems(
  board: BoardWithRelations,
  goal: string,
  scope: SprintProposalScopeDto,
): SprintProposalItemDto[] {
  const items: SprintProposalItemDto[] = [];
  const columns = board.columns;
  const todoCol =
    columns.find((c) => c.category === PrismaWorkflowCategory.TODO) ??
    columns.find((c) => c.category === PrismaWorkflowCategory.BACKLOG) ??
    columns.find((c) => c.category !== PrismaWorkflowCategory.DONE) ??
    columns[0];
  const backlogCol = columns.find(
    (c) => c.category === PrismaWorkflowCategory.BACKLOG,
  );
  const doneTaskIds = new Set(
    columns
      .filter((c) => c.category === PrismaWorkflowCategory.DONE)
      .flatMap((c) => c.tasks.map((t) => t.id)),
  );

  const headline = cleanGoalHeadline(goal);
  const newDrafts: Array<{ draftKey: string; title: string }> = [];

  if (todoCol && scope.maxNewTasks > 0) {
    const templates: Array<{
      suffix: string;
      description: string;
      priority: TaskPriorityDto;
      subtasks: string[];
      criteria: string[];
      dependsOnPrevious: boolean;
    }> = [
      {
        suffix: "Scope & acceptance checklist",
        description: `Define concrete scope, edge cases, and verification criteria for: ${goal}`,
        priority: "high",
        subtasks: [
          "Confirm inputs, edge cases, and rollback plan",
          "Review dependencies with existing board tasks",
        ],
        criteria: [
          "Scope and acceptance criteria are agreed before implementation starts",
          "Blocking dependencies are explicitly linked on the board",
        ],
        dependsOnPrevious: false,
      },
      {
        suffix: "Core implementation",
        description: `Implement the primary changes required to deliver: ${goal}`,
        priority: "high",
        subtasks: [
          "Implement core backend and UI changes",
          "Add unit and integration test coverage",
        ],
        criteria: [
          "Core workflow passes automated checks end-to-end",
          "No regressions in existing board workflows",
        ],
        dependsOnPrevious: true,
      },
      {
        suffix: "Verification & release readiness",
        description: `Verify telemetry, edge cases, and review readiness for: ${goal}`,
        priority: "medium",
        subtasks: [
          "Run full verification suite and smoke tests",
          "Document rollout and handoff notes",
        ],
        criteria: [
          "All automated checks pass cleanly",
          "Ready for human review sign-off",
        ],
        dependsOnPrevious: true,
      },
    ];

    const count = Math.min(scope.maxNewTasks, templates.length);
    for (let i = 0; i < count; i++) {
      const tpl = templates[i];
      const draftKey = `draft-${i + 1}`;
      const title = `${headline} — ${tpl.suffix}`;
      const dependsOnRefs =
        scope.includeDependencyLinks && tpl.dependsOnPrevious && i > 0
          ? [`draft-${i}`]
          : [];
      newDrafts.push({ draftKey, title });
      items.push({
        itemId: `prop-create-${i + 1}`,
        kind: "create_task",
        summary: `Add "${title}" to ${todoCol.name}`,
        rationale:
          i === 0
            ? `Establishes clear sprint entry criteria for "${headline}".`
            : `Sequences sprint execution after draft-${i} so work stays unblocked.`,
        draftKey,
        targetColumnId: todoCol.id,
        targetColumnName: todoCol.name,
        dependsOnRefs,
        inferred: true,
        before: {},
        after: {
          columnId: todoCol.id,
          columnName: todoCol.name,
          title,
          description: tpl.description,
          priority: tpl.priority,
          subtasks: tpl.subtasks,
          acceptanceCriteria: tpl.criteria,
          dependsOnRefs,
        },
      });
    }
  }

  // Pull unblocked Backlog tasks into Todo (never moving to Done)
  if (backlogCol && todoCol && backlogCol.id !== todoCol.id && scope.maxMoves > 0) {
    const candidates = backlogCol.tasks
      .filter((t) =>
        t.dependencies.every((d) => doneTaskIds.has(d.dependsOnTaskId)),
      )
      .slice(0, Math.min(scope.maxMoves, 2));

    for (let i = 0; i < candidates.length; i++) {
      const task = candidates[i];
      items.push({
        itemId: `prop-move-${i + 1}`,
        kind: "move_task",
        summary: `Pull ${task.taskKey} ("${task.title}") from ${backlogCol.name} to ${todoCol.name}`,
        rationale: "Task has no unresolved prerequisites and fits sprint intake.",
        taskId: task.id,
        taskKey: task.taskKey,
        targetColumnId: todoCol.id,
        targetColumnName: todoCol.name,
        dependsOnRefs: [],
        inferred: false,
        before: {
          columnId: backlogCol.id,
          columnName: backlogCol.name,
          title: task.title,
          priority: fromPrismaPriority(task.priority),
        },
        after: {
          columnId: todoCol.id,
          columnName: todoCol.name,
          title: task.title,
          priority: fromPrismaPriority(task.priority),
        },
      });
    }
  }

  // Elevate priority of an existing unfinished task that blocks other tasks
  const blockerCounts = new Map<string, number>();
  for (const col of columns) {
    for (const task of col.tasks) {
      for (const dep of task.dependencies) {
        if (!doneTaskIds.has(dep.dependsOnTaskId)) {
          blockerCounts.set(
            dep.dependsOnTaskId,
            (blockerCounts.get(dep.dependsOnTaskId) ?? 0) + 1,
          );
        }
      }
    }
  }

  const allNonDoneTasks = columns
    .filter((c) => c.category !== PrismaWorkflowCategory.DONE)
    .flatMap((c) => c.tasks.map((t) => ({ col: c, task: t })));

  const priorityCandidate = allNonDoneTasks.find(
    ({ task }) =>
      (blockerCounts.get(task.id) ?? 0) > 0 &&
      task.priority !== TaskPriority.HIGH &&
      task.priority !== TaskPriority.URGENT,
  );

  if (priorityCandidate) {
    const { col, task } = priorityCandidate;
    const blockedCount = blockerCounts.get(task.id) ?? 1;
    items.push({
      itemId: "prop-priority-1",
      kind: "update_priority",
      summary: `Raise ${task.taskKey} priority from ${fromPrismaPriority(task.priority)} to high`,
      rationale: `${task.taskKey} currently blocks ${blockedCount} downstream ${blockedCount === 1 ? "task" : "tasks"}.`,
      taskId: task.id,
      taskKey: task.taskKey,
      targetColumnId: col.id,
      targetColumnName: col.name,
      dependsOnRefs: [],
      inferred: false,
      before: {
        columnId: col.id,
        columnName: col.name,
        title: task.title,
        priority: fromPrismaPriority(task.priority),
      },
      after: {
        columnId: col.id,
        columnName: col.name,
        title: task.title,
        priority: "high",
      },
    });
  }

  // Fallback: if the board already has tasks and maxNewTasks == 0 and no backlog/priority changes,
  // elevate the first medium/low task in Todo so the proposal still contains a reviewable diff.
  if (items.length === 0 && allNonDoneTasks.length > 0) {
    const first = allNonDoneTasks[0];
    const nextPriority: TaskPriorityDto =
      first.task.priority === TaskPriority.HIGH ||
      first.task.priority === TaskPriority.URGENT
        ? "urgent"
        : "high";
    items.push({
      itemId: "prop-priority-1",
      kind: "update_priority",
      summary: `Focus ${first.task.taskKey} ("${first.task.title}") as ${nextPriority} priority`,
      rationale: `Aligns top active card with sprint goal "${headline}".`,
      taskId: first.task.id,
      taskKey: first.task.taskKey,
      targetColumnId: first.col.id,
      targetColumnName: first.col.name,
      dependsOnRefs: [],
      inferred: false,
      before: {
        columnId: first.col.id,
        columnName: first.col.name,
        title: first.task.title,
        priority: fromPrismaPriority(first.task.priority),
      },
      after: {
        columnId: first.col.id,
        columnName: first.col.name,
        title: first.task.title,
        priority: nextPriority,
      },
    });
  }

  return items;
}

@Injectable()
export class PlannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
  ) {}

  async listSprintProposals(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<SprintProposalDto[]> {
    await this.policy.requireBoardAccess(actor, boardId, "board:read");
    const rows = await this.prisma.sprintProposal.findMany({
      where: { boardId },
      orderBy: { createdAt: "desc" },
      take: 15,
    });
    const now = new Date();
    return rows.map((row) => serializeProposal(row, now));
  }

  async createSprintProposal(
    actor: AuthenticatedActor,
    boardId: string,
    input: CreateSprintProposalInput,
  ): Promise<SprintProposalDto> {
    const startMs = Date.now();
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "task:write",
    );
    const board = await loadRawBoardOrThrow(this.prisma, boardId);
    const scope = sprintProposalScopeSchema.parse(input.scope ?? {});
    const items = buildDeterministicSprintItems(board, input.goal, scope);
    const validation = validateSprintProposal(items, toPlannerSnapshot(board), {
      forbidDoneMoves: true,
    });

    const expiresAt = new Date(
      Date.now() + scope.expiresInHours * 60 * 60 * 1000,
    );

    const created = await this.prisma.sprintProposal.create({
      data: {
        workspaceId,
        boardId,
        createdByUserId: actor.id,
        baseBoardRevision: board.revision,
        goal: input.goal.trim(),
        scope: scope as unknown as Prisma.InputJsonValue,
        status: SprintProposalStatus.PENDING,
        items: items as unknown as Prisma.InputJsonValue,
        validation: validation as unknown as Prisma.InputJsonValue,
        expiresAt,
      },
    });

    await this.prisma.aiRun.create({
      data: {
        workspaceId,
        boardId,
        actorUserId: actor.id,
        operation: "sprint_proposal",
        provider: "deterministic-planner",
        model: "deterministic-planner-v1",
        promptVersion: PLANNER_PROMPT_VERSION,
        status: "succeeded",
        latencyMs: Math.max(1, Date.now() - startMs),
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        metrics: {
          proposalId: created.id,
          itemCount: items.length,
          baseBoardRevision: board.revision,
          valid: validation.valid,
        } as Prisma.InputJsonValue,
      },
    });

    return serializeProposal(created);
  }

  async validateProposalSubset(
    actor: AuthenticatedActor,
    boardId: string,
    proposalId: string,
    input: ValidateSprintProposalSubsetInput,
  ): Promise<ValidateSprintProposalSubsetResponse> {
    await this.policy.requireBoardAccess(actor, boardId, "board:read");
    const proposal = await this.prisma.sprintProposal.findFirst({
      where: { id: proposalId, boardId },
    });
    if (!proposal) {
      throw new NotFoundException(`Sprint proposal "${proposalId}" was not found.`);
    }
    const board = await loadRawBoardOrThrow(this.prisma, boardId);
    const items = sprintProposalItemSchema.array().parse(proposal.items ?? []);
    const now = new Date();
    const expired =
      proposal.status === SprintProposalStatus.EXPIRED ||
      proposal.expiresAt <= now;
    const staleRevision = board.revision !== proposal.baseBoardRevision;
    const validation = validateSprintProposal(items, toPlannerSnapshot(board), {
      approvedItemIds: input.approvedItemIds,
      forbidDoneMoves: actor.actorType === "AGENT",
    });

    return {
      proposalId: proposal.id,
      boardRevision: board.revision,
      staleRevision,
      expired,
      validation,
    };
  }

  async applySprintProposal(
    actor: AuthenticatedActor,
    boardId: string,
    proposalId: string,
    input: ApplySprintProposalInput,
  ): Promise<ApplySprintProposalResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "task:write",
    );

    const existingProposal = await this.prisma.sprintProposal.findFirst({
      where: { id: proposalId, boardId },
    });
    if (!existingProposal) {
      throw new NotFoundException(`Sprint proposal "${proposalId}" was not found.`);
    }
    if (existingProposal.status === SprintProposalStatus.APPLIED) {
      throw new ConflictException("This sprint proposal has already been applied.");
    }
    if (existingProposal.status === SprintProposalStatus.REJECTED) {
      throw new ConflictException("This sprint proposal has been rejected.");
    }

    const now = new Date();
    if (
      existingProposal.status === SprintProposalStatus.EXPIRED ||
      existingProposal.expiresAt <= now
    ) {
      await this.prisma.sprintProposal.update({
        where: { id: existingProposal.id },
        data: { status: SprintProposalStatus.EXPIRED },
      });
      throw new ConflictException(
        "This sprint proposal has expired. Generate a fresh sprint proposal.",
      );
    }

    const expectedRevision =
      input.expectedBoardRevision ?? existingProposal.baseBoardRevision;
    if (expectedRevision !== existingProposal.baseBoardRevision) {
      const latestBoard = await loadRawBoardOrThrow(this.prisma, boardId);
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        message:
          "The board has changed since this sprint proposal was generated. Generate a fresh proposal before applying.",
        latestRevision: latestBoard.revision,
        board: serializeBoard(latestBoard),
      });
    }

    const allItems = sprintProposalItemSchema
      .array()
      .parse(existingProposal.items ?? []);
    const approvedSet = new Set(input.approvedItemIds);
    const approvedItems = allItems.filter((item) =>
      approvedSet.has(item.itemId),
    );
    if (approvedItems.length === 0) {
      throw new BadRequestException(
        "Select at least one valid proposal item to apply.",
      );
    }

    const txResult = await this.prisma.$transaction(async (tx) => {
      const bumped = await tx.board.updateMany({
        where: { id: boardId, revision: expectedRevision },
        data: { revision: { increment: 1 } },
      });
      if (bumped.count === 0) {
        const latestBoard = await loadRawBoardOrThrow(tx, boardId);
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          message:
            "This board was modified after the sprint proposal was generated (stale revision). Generate a fresh proposal before applying.",
          latestRevision: latestBoard.revision,
          board: serializeBoard(latestBoard),
        });
      }

      const board = await loadRawBoardOrThrow(tx, boardId);
      const columnById = new Map(board.columns.map((c) => [c.id, c]));

      // Enforce human-review boundary for agent actors
      if (actor.actorType === "AGENT") {
        for (const item of approvedItems) {
          if (
            (item.kind === "create_task" || item.kind === "move_task") &&
            item.targetColumnId &&
            columnById.get(item.targetColumnId)?.category ===
              PrismaWorkflowCategory.DONE
          ) {
            throw new ForbiddenException(
              "Agents cannot apply sprint changes directly into a Done column.",
            );
          }
        }
      }

      // Revalidate approved subset against in-transaction board state
      const validation: SprintProposalValidationDto = validateSprintProposal(
        allItems,
        toPlannerSnapshot(board),
        {
          approvedItemIds: input.approvedItemIds,
          forbidDoneMoves: actor.actorType === "AGENT",
        },
      );
      if (!validation.valid) {
        throw new BadRequestException({
          statusCode: 400,
          error: "Bad Request",
          message: validation.errors[0] ?? "Sprint proposal subset is invalid.",
          validation,
        });
      }

      const draftKeyToTaskId = new Map<string, string>();
      const createdTaskIds: string[] = [];
      let nextTaskNumber = board.nextTaskNumber;

      // Track column tail positions
      const tailPositionByColumn = new Map<string, number>();
      for (const col of board.columns) {
        tailPositionByColumn.set(col.id, col.tasks.length);
      }

      // 1. Create approved new tasks
      const createItems = approvedItems.filter((i) => i.kind === "create_task");
      for (const item of createItems) {
        const colId = item.targetColumnId!;
        const position = tailPositionByColumn.get(colId) ?? 0;
        tailPositionByColumn.set(colId, position + 1);
        const taskKey = `${board.keyPrefix}-${nextTaskNumber++}`;
        const subtasks = (item.after.subtasks ?? []).map((title, idx) => ({
          title: title.trim(),
          isCompleted: false,
          position: idx,
        }));

        const createdTask = await tx.task.create({
          data: {
            boardId,
            columnId: colId,
            taskKey,
            title: (item.after.title ?? item.summary).trim(),
            description: (item.after.description ?? "").trim(),
            acceptanceCriteria: item.after.acceptanceCriteria ?? [],
            priority: toPrismaPriority(item.after.priority ?? "medium"),
            position,
            subtasks: subtasks.length > 0 ? { create: subtasks } : undefined,
          },
        });
        createdTaskIds.push(createdTask.id);
        if (item.draftKey) {
          draftKeyToTaskId.set(item.draftKey, createdTask.id);
        }
      }

      if (createItems.length > 0) {
        await tx.board.update({
          where: { id: boardId },
          data: { nextTaskNumber },
        });
      }

      // 2. Apply approved task moves
      const moveItems = approvedItems.filter((i) => i.kind === "move_task");
      const touchedColumnIds = new Set<string>();
      for (const item of moveItems) {
        const existingTask = await tx.task.findUnique({
          where: { id: item.taskId! },
        });
        if (!existingTask || existingTask.boardId !== boardId) continue;
        if (existingTask.columnId === item.targetColumnId!) continue;
        touchedColumnIds.add(existingTask.columnId);
        touchedColumnIds.add(item.targetColumnId!);
        const nextPos = tailPositionByColumn.get(item.targetColumnId!) ?? 0;
        tailPositionByColumn.set(item.targetColumnId!, nextPos + 1);
        await tx.task.update({
          where: { id: existingTask.id },
          data: {
            columnId: item.targetColumnId!,
            position: nextPos,
          },
        });
      }

      // Compact positions in any column touched by moves
      for (const colId of touchedColumnIds) {
        const colTasks = await tx.task.findMany({
          where: { columnId: colId, archivedAt: null },
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          select: { id: true, position: true },
        });
        for (let idx = 0; idx < colTasks.length; idx++) {
          if (colTasks[idx].position !== idx) {
            await tx.task.update({
              where: { id: colTasks[idx].id },
              data: { position: idx },
            });
          }
        }
      }

      // 3. Apply approved priority updates
      for (const item of approvedItems.filter(
        (i) => i.kind === "update_priority",
      )) {
        await tx.task.update({
          where: { id: item.taskId! },
          data: {
            priority: toPrismaPriority(item.after.priority ?? "high"),
          },
        });
      }

      // 4. Insert dependencies for created tasks and explicit add_dependency items
      const resolveRef = (ref: string) => draftKeyToTaskId.get(ref) ?? ref;
      const depPairs: Array<{ taskId: string; dependsOnTaskId: string }> = [];

      for (const item of createItems) {
        const taskId = item.draftKey ? draftKeyToTaskId.get(item.draftKey) : null;
        if (!taskId) continue;
        for (const depRef of item.dependsOnRefs ?? []) {
          const dependsOnTaskId = resolveRef(depRef);
          if (dependsOnTaskId && dependsOnTaskId !== taskId) {
            depPairs.push({ taskId, dependsOnTaskId });
          }
        }
      }

      for (const item of approvedItems.filter(
        (i) => i.kind === "add_dependency",
      )) {
        const subjectId = resolveRef(item.taskId ?? item.draftKey ?? "");
        if (!subjectId) continue;
        for (const depRef of item.dependsOnRefs ?? []) {
          const dependsOnTaskId = resolveRef(depRef);
          if (dependsOnTaskId && dependsOnTaskId !== subjectId) {
            depPairs.push({ taskId: subjectId, dependsOnTaskId });
          }
        }
      }

      if (depPairs.length > 0) {
        await tx.taskDependency.createMany({
          data: depPairs.map((pair) => ({
            boardId,
            taskId: pair.taskId,
            dependsOnTaskId: pair.dependsOnTaskId,
          })),
          skipDuplicates: true,
        });
      }

      const finalBoard = await loadRawBoardOrThrow(tx, boardId);

      const updatedProposal = await tx.sprintProposal.update({
        where: { id: existingProposal.id },
        data: {
          status: SprintProposalStatus.APPLIED,
          appliedItemIds: approvedItems.map((i) => i.itemId),
          appliedAt: new Date(),
          appliedBoardRevision: finalBoard.revision,
          validation: validation as unknown as Prisma.InputJsonValue,
        },
      });

      const event = await this.activity.record(tx, {
        workspaceId,
        boardId,
        actor,
        entityType: "board",
        entityId: boardId,
        action: "sprint.proposal_applied",
        changes: {
          proposalId: updatedProposal.id,
          goal: updatedProposal.goal,
          appliedCount: approvedItems.length,
          createdTaskCount: createdTaskIds.length,
          boardRevision: finalBoard.revision,
        },
      });

      return {
        proposal: serializeProposal(updatedProposal),
        board: serializeBoard(finalBoard),
        createdTaskIds,
        event,
      };
    });

    this.realtime.emitBoardEvent({
      activityEvent: txResult.event,
      workspaceId,
      boardId,
      boardRevision: txResult.board.revision,
      board: txResult.board,
    });

    return {
      proposal: txResult.proposal,
      board: txResult.board,
      createdTaskIds: txResult.createdTaskIds,
    };
  }

  async rejectSprintProposal(
    actor: AuthenticatedActor,
    boardId: string,
    proposalId: string,
  ): Promise<SprintProposalDto> {
    await this.policy.requireBoardAccess(actor, boardId, "task:write");
    const proposal = await this.prisma.sprintProposal.findFirst({
      where: { id: proposalId, boardId },
    });
    if (!proposal) {
      throw new NotFoundException(`Sprint proposal "${proposalId}" was not found.`);
    }
    if (proposal.status === SprintProposalStatus.APPLIED) {
      throw new ConflictException("Cannot reject a proposal that was already applied.");
    }
    const updated = await this.prisma.sprintProposal.update({
      where: { id: proposal.id },
      data: { status: SprintProposalStatus.REJECTED },
    });
    return serializeProposal(updated);
  }

  async listBoardSummaries(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<BoardSummariesResponse> {
    await this.policy.requireBoardAccess(actor, boardId, "board:read");
    const [summaries, schedule] = await Promise.all([
      this.prisma.boardSummary.findMany({
        where: { boardId },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      this.prisma.summarySchedule.findUnique({ where: { boardId } }),
    ]);

    return {
      summaries: summaries.map(serializeSummary),
      schedule: serializeSchedule(boardId, schedule),
    };
  }

  async generateBoardSummary(
    actor: AuthenticatedActor | null,
    boardId: string,
    kind: BoardSummaryKindDto,
    options?: {
      trigger?: "on_demand" | "scheduled";
      now?: Date;
    },
  ): Promise<BoardSummaryDto> {
    let workspaceId: string;
    if (actor) {
      const access = await this.policy.requireBoardAccess(actor, boardId, "board:read");
      workspaceId = access.workspaceId;
    } else {
      const row = await this.prisma.board.findUnique({
        where: { id: boardId },
        select: { workspaceId: true },
      });
      if (!row) throw new NotFoundException(`Board "${boardId}" was not found.`);
      workspaceId = row.workspaceId;
    }

    const now = options?.now ?? new Date();
    const windowMs =
      kind === "weekly" ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    const periodStart = new Date(now.getTime() - windowMs);
    const periodEnd = now;

    const [board, events] = await Promise.all([
      loadRawBoardOrThrow(this.prisma, boardId),
      this.prisma.activityEvent.findMany({
        where: { boardId },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
    ]);

    const doneColIds = new Set(
      board.columns
        .filter((c) => c.category === PrismaWorkflowCategory.DONE)
        .map((c) => c.id),
    );
    const reviewColIds = new Set(
      board.columns
        .filter((c) => c.category === PrismaWorkflowCategory.REVIEW)
        .map((c) => c.id),
    );
    const doneTaskIds = new Set(
      board.columns
        .filter((c) => c.category === PrismaWorkflowCategory.DONE)
        .flatMap((c) => c.tasks.map((t) => t.id)),
    );

    const allTasks = board.columns.flatMap((col) =>
      col.tasks.map((task) => ({
        col,
        category: fromPrismaCategory(col.category),
        task,
      })),
    );

    // Deterministic entry timestamp per task into its current column from ActivityEvent history
    const latestStateEntryByTask = new Map<string, Date>();
    const periodEvents = events.filter((e) => e.createdAt >= periodStart);

    for (const ev of events) {
      if (!ev.taskId || latestStateEntryByTask.has(ev.taskId)) continue;
      if (
        ev.action === "task.moved" ||
        ev.action === "task.claimed" ||
        ev.action === "task.submitted_for_review" ||
        ev.action === "task.created"
      ) {
        latestStateEntryByTask.set(ev.taskId, ev.createdAt);
      }
    }

    const completedTaskIdsInPeriod = new Set<string>();
    const movedToReviewTaskIdsInPeriod = new Set<string>();
    let humanActivityCount = 0;
    let agentActivityCount = 0;

    for (const ev of periodEvents) {
      if (ev.actorType === ActorType.AGENT) {
        agentActivityCount += 1;
      } else if (ev.actorType === ActorType.USER) {
        humanActivityCount += 1;
      }
      const changes = (ev.changes ?? {}) as Record<string, unknown>;
      const toColumnId =
        typeof changes.toColumnId === "string"
          ? changes.toColumnId
          : typeof changes.columnId === "string"
            ? changes.columnId
            : undefined;
      if (ev.taskId && toColumnId && doneColIds.has(toColumnId)) {
        completedTaskIdsInPeriod.add(ev.taskId);
      }
      if (
        ev.taskId &&
        (ev.action === "task.submitted_for_review" ||
          (toColumnId && reviewColIds.has(toColumnId)))
      ) {
        movedToReviewTaskIdsInPeriod.add(ev.taskId);
      }
    }

    // Fallback: include tasks currently in DONE updated within period even if seeded/moved without an event
    for (const entry of allTasks) {
      if (
        entry.col.category === PrismaWorkflowCategory.DONE &&
        entry.task.updatedAt >= periodStart
      ) {
        completedTaskIdsInPeriod.add(entry.task.id);
      }
    }

    const createdInPeriodTasks = allTasks.filter(
      (e) => e.task.createdAt >= periodStart,
    );
    const inProgressTasks = allTasks.filter(
      (e) => e.col.category === PrismaWorkflowCategory.IN_PROGRESS,
    );
    const inReviewTasks = allTasks.filter(
      (e) => e.col.category === PrismaWorkflowCategory.REVIEW,
    );
    const blockedTasks = allTasks.filter(
      (e) =>
        e.col.category !== PrismaWorkflowCategory.DONE &&
        e.task.dependencies.some((d) => !doneTaskIds.has(d.dependsOnTaskId)),
    );

    // Deterministic state durations grouped by workflow category
    const durationsByCategory = new Map<WorkflowCategory, number[]>();
    const stalledCandidates: StalledTaskMetricDto[] = [];

    for (const { col, category, task } of allTasks) {
      const enteredAt = latestStateEntryByTask.get(task.id) ?? task.createdAt;
      const hoursInState = round1(
        Math.max(0, (periodEnd.getTime() - enteredAt.getTime()) / 3_600_000),
      );
      const list = durationsByCategory.get(category) ?? [];
      list.push(hoursInState);
      durationsByCategory.set(category, list);

      if (col.category !== PrismaWorkflowCategory.DONE) {
        stalledCandidates.push({
          taskId: task.id,
          taskKey: task.taskKey,
          title: task.title,
          columnName: col.name,
          columnCategory: category,
          hoursInState,
          url: `#task-${task.id}`,
        });
      }
    }

    const stateDurations: StateDurationMetricDto[] = Array.from(
      durationsByCategory.entries(),
    ).map(([category, hours]) => ({
      category,
      taskCount: hours.length,
      avgHoursInState: round1(
        hours.reduce((sum, h) => sum + h, 0) / Math.max(1, hours.length),
      ),
      maxHoursInState: round1(Math.max(...hours)),
    }));

    stalledCandidates.sort(
      (a, b) =>
        b.hoursInState - a.hoursInState || a.taskKey.localeCompare(b.taskKey),
    );
    const longestStalledTasks = stalledCandidates.slice(0, 5);

    const metrics: BoardSummaryMetricsDto = {
      totalTasks: allTasks.length,
      columnCounts: board.columns.map((c) => ({
        columnId: c.id,
        name: c.name,
        category: fromPrismaCategory(c.category),
        count: c.tasks.length,
      })),
      completedInPeriod: completedTaskIdsInPeriod.size,
      createdInPeriod: createdInPeriodTasks.length,
      movedToReviewInPeriod: movedToReviewTaskIdsInPeriod.size,
      inProgressCount: inProgressTasks.length,
      inReviewCount: inReviewTasks.length,
      blockedCount: blockedTasks.length,
      humanActivityCount,
      agentActivityCount,
      stateDurations,
      longestStalledTasks,
    };

    // Build deterministic server-constructed task citations (deduped)
    const citedTaskMap = new Map<string, TaskCitationDto>();
    const addCitation = (entry: (typeof allTasks)[number]) => {
      if (citedTaskMap.has(entry.task.id)) return;
      citedTaskMap.set(entry.task.id, {
        id: `task-cite-${entry.task.id}`,
        kind: "task",
        taskId: entry.task.id,
        taskKey: entry.task.taskKey,
        title: entry.task.title,
        columnName: entry.col.name,
        columnCategory: entry.category,
        priority: fromPrismaPriority(entry.task.priority),
        url: `#task-${entry.task.id}`,
      });
    };

    for (const entry of blockedTasks) addCitation(entry);
    for (const entry of inReviewTasks) addCitation(entry);
    for (const entry of inProgressTasks) addCitation(entry);
    for (const entry of allTasks.filter((e) =>
      completedTaskIdsInPeriod.has(e.task.id),
    )) {
      addCitation(entry);
    }
    if (citedTaskMap.size === 0) {
      for (const entry of allTasks.slice(0, 5)) addCitation(entry);
    }
    const citations = Array.from(citedTaskMap.values()).slice(0, 12);

    const periodLabel = kind === "weekly" ? "last 7 days" : "last 24 hours";
    const columnBreakdown = metrics.columnCounts
      .map((c) => `${c.name}: ${c.count}`)
      .join(", ");
    const lines = [
      `${kind === "weekly" ? "Weekly" : "Stand-up"} summary for "${board.name}" (${periodLabel}, rev ${board.revision}):`,
      `• Board snapshot: ${metrics.totalTasks} total ${metrics.totalTasks === 1 ? "task" : "tasks"} (${columnBreakdown || "no columns"}).`,
      `• Activity (${periodLabel}): ${metrics.completedInPeriod} completed, ${metrics.movedToReviewInPeriod} submitted/moved to Review, ${metrics.createdInPeriod} created (${metrics.humanActivityCount} human / ${metrics.agentActivityCount} agent events).`,
      `• Active work: ${metrics.inProgressCount} in progress, ${metrics.inReviewCount} awaiting review, ${metrics.blockedCount} blocked.`,
    ];
    if (blockedTasks.length > 0) {
      lines.push(
        `• Blocked cards: ${blockedTasks
          .slice(0, 4)
          .map((b) => `${b.task.taskKey} (${b.task.title})`)
          .join(", ")}.`,
      );
    }
    if (inReviewTasks.length > 0) {
      lines.push(
        `• Needs human review: ${inReviewTasks
          .slice(0, 4)
          .map((r) => `${r.task.taskKey} (${r.task.title})`)
          .join(", ")}.`,
      );
    }
    if (longestStalledTasks.length > 0) {
      const top = longestStalledTasks[0];
      lines.push(
        `• Longest in current state: ${top.taskKey} (${top.columnName}, ${top.hoursInState}h).`,
      );
    }

    const persisted = await this.prisma.boardSummary.create({
      data: {
        workspaceId,
        boardId,
        createdByUserId: actor?.id ?? null,
        kind:
          kind === "weekly"
            ? BoardSummaryKind.WEEKLY
            : BoardSummaryKind.STANDUP,
        trigger: options?.trigger ?? "on_demand",
        periodStart,
        periodEnd,
        boardRevision: board.revision,
        metrics: metrics as unknown as Prisma.InputJsonValue,
        narrative: lines.join("\n"),
        citations: citations as unknown as Prisma.InputJsonValue,
      },
    });

    return serializeSummary(persisted);
  }

  async updateSummarySchedule(
    actor: AuthenticatedActor,
    boardId: string,
    input: UpdateSummaryScheduleInput,
  ): Promise<SummaryScheduleDto> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "task:write",
    );
    const updated = await this.prisma.summarySchedule.upsert({
      where: { boardId },
      create: {
        workspaceId,
        boardId,
        standupEnabled: input.standupEnabled ?? false,
        weeklyEnabled: input.weeklyEnabled ?? false,
        standupHourUtc: input.standupHourUtc ?? 9,
        weeklyDayUtc: input.weeklyDayUtc ?? 1,
        weeklyHourUtc: input.weeklyHourUtc ?? 9,
      },
      update: {
        standupEnabled: input.standupEnabled,
        weeklyEnabled: input.weeklyEnabled,
        standupHourUtc: input.standupHourUtc,
        weeklyDayUtc: input.weeklyDayUtc,
        weeklyHourUtc: input.weeklyHourUtc,
      },
    });
    return serializeSchedule(boardId, updated);
  }

  /**
   * Executes due opt-in scheduled summaries (called by SummarySchedulerService when enabled,
   * or directly in tests to verify deterministic scheduled summary runs).
   */
  async runDueSchedules(now = new Date()): Promise<{
    generatedCount: number;
    generatedIds: string[];
  }> {
    const schedules = await this.prisma.summarySchedule.findMany({
      where: {
        OR: [{ standupEnabled: true }, { weeklyEnabled: true }],
      },
    });

    const generatedIds: string[] = [];
    const hourUtc = now.getUTCHours();
    const dayUtc = now.getUTCDay();

    for (const schedule of schedules) {
      if (schedule.standupEnabled) {
        const msSinceLast = schedule.lastStandupAt
          ? now.getTime() - schedule.lastStandupAt.getTime()
          : Infinity;
        const standupDue =
          msSinceLast >= 20 * 60 * 60 * 1000 &&
          hourUtc >= schedule.standupHourUtc;
        if (standupDue) {
          const summary = await this.generateBoardSummary(
            null,
            schedule.boardId,
            "standup",
            { trigger: "scheduled", now },
          );
          await this.prisma.summarySchedule.update({
            where: { id: schedule.id },
            data: { lastStandupAt: now },
          });
          generatedIds.push(summary.id);
        }
      }

      if (schedule.weeklyEnabled) {
        const msSinceLast = schedule.lastWeeklyAt
          ? now.getTime() - schedule.lastWeeklyAt.getTime()
          : Infinity;
        const weeklyDue =
          msSinceLast >= 6 * 24 * 60 * 60 * 1000 &&
          dayUtc === schedule.weeklyDayUtc &&
          hourUtc >= schedule.weeklyHourUtc;
        if (weeklyDue) {
          const summary = await this.generateBoardSummary(
            null,
            schedule.boardId,
            "weekly",
            { trigger: "scheduled", now },
          );
          await this.prisma.summarySchedule.update({
            where: { id: schedule.id },
            data: { lastWeeklyAt: now },
          });
          generatedIds.push(summary.id);
        }
      }
    }

    return { generatedCount: generatedIds.length, generatedIds };
  }
}
