import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type {
  BoardDto,
  CreateTaskInput,
  MoveTaskInput,
  ToggleSubtaskInput,
  UpdateTaskInput,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  type AuthenticatedActor,
} from "../auth/policies";
import {
  loadBoardOrThrow,
  throwBoardRevisionConflict,
} from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
  ) {}

  async createTask(
    actor: AuthenticatedActor,
    boardId: string,
    input: CreateTaskInput,
  ): Promise<{ board: BoardDto; createdTaskId: string }> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "task:write",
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

      const column = await tx.column.findFirst({
        where: { id: input.columnId, boardId },
        select: { id: true, name: true },
      });
      if (!column) {
        throw new BadRequestException(
          `Column "${input.columnId}" does not belong to board "${boardId}".`,
        );
      }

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

      await this.activity.record(tx, {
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

    return result!;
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
          select: { id: true },
        });
        if (!destColumn) {
          throw new BadRequestException(
            `Target column "${input.columnId}" does not belong to board "${boardId}".`,
          );
        }
        nextColumnId = destColumn.id;
        const posAgg = await tx.task.aggregate({
          where: { columnId: destColumn.id, archivedAt: null },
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
      if (nextColumnId !== task.columnId) {
        changes.columnId = { from: task.columnId, to: nextColumnId };
      }
      if (input.subtasks !== undefined) {
        changes.subtaskCount = input.subtasks.length;
      }

      await this.activity.record(tx, {
        workspaceId,
        boardId,
        taskId: task.id,
        actor,
        entityType: "task",
        entityId: task.id,
        action: "task.updated",
        changes,
      });

      return loadBoardOrThrow(tx, workspaceId, boardId);
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    return result!;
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

      const targetColumn = await tx.column.findFirst({
        where: { id: input.targetColumnId, boardId },
        select: { id: true, name: true },
      });
      if (!targetColumn) {
        throw new BadRequestException(
          `Target column "${input.targetColumnId}" does not belong to board "${boardId}".`,
        );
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

      await this.activity.record(tx, {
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

      return loadBoardOrThrow(tx, workspaceId, boardId);
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    return result!;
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

      await this.activity.record(tx, {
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

      return loadBoardOrThrow(tx, workspaceId, boardId);
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    return result!;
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

      await this.activity.record(tx, {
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

      return loadBoardOrThrow(tx, workspaceId, boardId);
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        expectedBoardRevision ?? 0,
      );
    }

    return result!;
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
