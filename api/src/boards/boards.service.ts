import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  inferColumnCategory,
  normalizeColumnKey,
  type ActivityListResponse,
  type BoardDto,
  type BoardsListResponse,
  type CreateBoardInput,
  type ImportBoardsInput,
  type ImportBoardsResponse,
  type UpdateBoardInput,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import {
  AccessPolicyService,
  fromPrismaRole,
  type AuthenticatedActor,
} from "../auth/policies";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import {
  boardInclude,
  deriveKeyPrefix,
  isBoardKeyPrefixUniqueError,
  loadBoardOrThrow,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
  serializeBoard,
  throwBoardRevisionConflict,
  toPrismaCategory,
} from "./board-mapper";

const MAX_PREFIX_RETRY_ATTEMPTS = 5;

@Injectable()
export class BoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
  ) {}

  async listBoards(
    actor: AuthenticatedActor,
    requestedWorkspaceId?: string,
  ): Promise<BoardsListResponse> {
    const workspaceId =
      requestedWorkspaceId ??
      (await this.policy.resolveDefaultWorkspaceId(actor));
    const { role } = await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "board:read",
    );

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: { id: true, slug: true, name: true },
    });
    if (!workspace) {
      throw new NotFoundException(`Workspace "${workspaceId}" was not found.`);
    }

    const boards = await this.prisma.board.findMany({
      where: { workspaceId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      include: boardInclude,
    });

    return {
      workspace: {
        ...workspace,
        role: fromPrismaRole(role),
      },
      boards: boards.map(serializeBoard),
    };
  }

  async getBoard(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<BoardDto> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:read",
    );
    return loadBoardOrThrow(this.prisma, workspaceId, boardId);
  }

  async listBoardActivity(
    actor: AuthenticatedActor,
    boardId: string,
    limit?: number,
  ): Promise<ActivityListResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "activity:read",
    );
    const events = await this.activity.listBoardEvents(
      workspaceId,
      boardId,
      limit,
    );
    return { events };
  }

  async createBoard(
    actor: AuthenticatedActor,
    input: CreateBoardInput,
  ): Promise<BoardDto> {
    const workspaceId =
      input.workspaceId ??
      (await this.policy.resolveDefaultWorkspaceId(actor));
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "board:create",
    );

    const requestedPrefix = input.keyPrefix
      ? normalizeKeyPrefix(input.keyPrefix)
      : undefined;
    const maxAttempts = requestedPrefix ? 1 : MAX_PREFIX_RETRY_ATTEMPTS;

    let created:
      | { board: BoardDto; activityEvent: Awaited<ReturnType<ActivityService["record"]>> }
      | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        created = await this.prisma.$transaction(async (tx) => {
          const existingBoards = await tx.board.findMany({
            where: { workspaceId },
            select: { keyPrefix: true, position: true },
          });
          const existingPrefixes = new Set(
            existingBoards.map((b) => normalizeKeyPrefix(b.keyPrefix)),
          );

          let keyPrefix: string;
          if (requestedPrefix) {
            if (existingPrefixes.has(requestedPrefix)) {
              throw new ConflictException(
                `Board prefix "${requestedPrefix}" is already in use in this workspace. Choose another prefix or leave it blank to auto-assign.`,
              );
            }
            keyPrefix = requestedPrefix;
          } else {
            keyPrefix = resolveUniqueKeyPrefix(
              deriveKeyPrefix(input.name),
              existingPrefixes,
            );
          }

          const nextPosition =
            existingBoards.reduce((max, b) => Math.max(max, b.position), -1) +
            1;

          const board = await tx.board.create({
            data: {
              workspaceId,
              name: input.name.trim(),
              keyPrefix,
              position: nextPosition,
              revision: 1,
              nextTaskNumber: 1,
              columns: {
                create: input.columns.map((col, index) => ({
                  name: col.name.trim(),
                  normalizedName: normalizeColumnKey(col.name),
                  category: toPrismaCategory(
                    col.category ?? inferColumnCategory(col.name),
                  ),
                  position: index,
                })),
              },
            },
            include: boardInclude,
          });

          const activityEvent = await this.activity.record(tx, {
            workspaceId,
            boardId: board.id,
            actor,
            entityType: "board",
            entityId: board.id,
            action: "board.created",
            changes: {
              name: board.name,
              keyPrefix: board.keyPrefix,
              columnCount: board.columns.length,
            },
          });

          return { board: serializeBoard(board), activityEvent };
        });
        break;
      } catch (error) {
        if (isBoardKeyPrefixUniqueError(error)) {
          if (requestedPrefix) {
            throw new ConflictException(
              `Board prefix "${requestedPrefix}" is already in use in this workspace. Choose another prefix or leave it blank to auto-assign.`,
            );
          }
          if (attempt < maxAttempts) {
            continue;
          }
        }
        throw error;
      }
    }

    if (!created) {
      throw new ConflictException(
        "Could not allocate a unique board prefix. Please try again.",
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: created.activityEvent,
      workspaceId,
      boardId: created.board.id,
      boardRevision: created.board.revision,
      board: created.board,
      notifyWorkspace: true,
    });

    return created.board;
  }

  async updateBoard(
    actor: AuthenticatedActor,
    boardId: string,
    input: UpdateBoardInput,
  ): Promise<BoardDto> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:update",
    );

    const result = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.board.updateMany({
        where: {
          id: boardId,
          workspaceId,
          revision: input.expectedBoardRevision,
        },
        data: {
          name: input.name.trim(),
          revision: { increment: 1 },
        },
      });

      if (locked.count === 0) {
        return null;
      }

      const currentColumns = await tx.column.findMany({
        where: { boardId },
        select: { id: true, category: true, normalizedName: true },
      });
      const currentById = new Map(currentColumns.map((c) => [c.id, c]));

      const keptIds = new Set<string>();
      for (const col of input.columns) {
        if (col.id && currentById.has(col.id)) {
          keptIds.add(col.id);
        }
      }

      const removedIds = currentColumns
        .filter((c) => !keptIds.has(c.id))
        .map((c) => c.id);
      if (removedIds.length > 0) {
        await tx.column.deleteMany({
          where: { boardId, id: { in: removedIds } },
        });
      }

      for (const id of keptIds) {
        await tx.column.update({
          where: { id },
          data: { normalizedName: `__tmp__${id}` },
        });
      }

      for (let index = 0; index < input.columns.length; index++) {
        const col = input.columns[index];
        const trimmedName = col.name.trim();
        const normalizedName = normalizeColumnKey(trimmedName);
        if (col.id && currentById.has(col.id)) {
          const existing = currentById.get(col.id)!;
          await tx.column.update({
            where: { id: col.id },
            data: {
              name: trimmedName,
              normalizedName,
              position: index,
              category: col.category
                ? toPrismaCategory(col.category)
                : existing.category,
            },
          });
        } else {
          await tx.column.create({
            data: {
              boardId,
              name: trimmedName,
              normalizedName,
              category: toPrismaCategory(
                col.category ?? inferColumnCategory(trimmedName),
              ),
              position: index,
            },
          });
        }
      }

      const updatedBoard = await loadBoardOrThrow(tx, workspaceId, boardId);

      const activityEvent = await this.activity.record(tx, {
        workspaceId,
        boardId,
        actor,
        entityType: "board",
        entityId: boardId,
        action: "board.updated",
        changes: {
          name: updatedBoard.name,
          revision: updatedBoard.revision,
          columnNames: updatedBoard.columns.map((c) => c.name),
        },
      });

      return { board: updatedBoard, activityEvent };
    });

    if (!result) {
      await throwBoardRevisionConflict(
        this.prisma,
        workspaceId,
        boardId,
        input.expectedBoardRevision,
      );
    }

    this.realtime.emitBoardEvent({
      activityEvent: result!.activityEvent,
      workspaceId,
      boardId: result!.board.id,
      boardRevision: result!.board.revision,
      board: result!.board,
      notifyWorkspace: true,
    });

    return result!.board;
  }

  async deleteBoard(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<{ deletedId: string }> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:delete",
    );

    const activityEvent = await this.prisma.$transaction(async (tx) => {
      const board = await tx.board.findFirst({
        where: { id: boardId, workspaceId },
        select: { id: true, name: true },
      });
      if (!board) {
        throw new NotFoundException(`Board "${boardId}" was not found.`);
      }

      await tx.board.delete({ where: { id: board.id } });

      return this.activity.record(tx, {
        workspaceId,
        boardId: null,
        actor,
        entityType: "board",
        entityId: board.id,
        action: "board.deleted",
        changes: { name: board.name },
      });
    });

    this.realtime.emitBoardEvent({
      activityEvent,
      workspaceId,
      boardId,
      boardRevision: null,
      deletedBoardId: boardId,
      notifyWorkspace: true,
    });

    return { deletedId: boardId };
  }

  async importBoards(
    actor: AuthenticatedActor,
    input: ImportBoardsInput,
  ): Promise<ImportBoardsResponse> {
    if (input.boards.length === 0) {
      throw new BadRequestException("At least one board is required.");
    }

    const workspaceId =
      input.workspaceId ??
      (await this.policy.resolveDefaultWorkspaceId(actor));
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "board:import",
    );

    let imported:
      | {
          duplicate: boolean;
          boards: BoardDto[];
          activityEvent:
            | Awaited<ReturnType<ActivityService["record"]>>
            | undefined;
        }
      | undefined;

    for (let attempt = 1; attempt <= MAX_PREFIX_RETRY_ATTEMPTS; attempt++) {
      try {
        imported = await this.prisma.$transaction(async (tx) => {
          const existingBatch = await tx.importBatch.findUnique({
            where: {
              workspaceId_idempotencyKey: {
                workspaceId,
                idempotencyKey: input.idempotencyKey,
              },
            },
          });

          if (existingBatch) {
            const existingBoards = await tx.board.findMany({
              where: {
                workspaceId,
                id: { in: existingBatch.createdBoardIds },
              },
              orderBy: [{ position: "asc" }, { createdAt: "asc" }],
              include: boardInclude,
            });
            return {
              duplicate: true,
              boards: existingBoards.map(serializeBoard),
              activityEvent: undefined,
            };
          }

          const existingWorkspaceBoards = await tx.board.findMany({
            where: { workspaceId },
            select: { name: true, keyPrefix: true, position: true },
          });
          const existingNames = new Set(
            existingWorkspaceBoards.map((b) => b.name),
          );
          const existingPrefixes = new Set(
            existingWorkspaceBoards.map((b) => normalizeKeyPrefix(b.keyPrefix)),
          );
          let nextPosition =
            existingWorkspaceBoards.reduce(
              (max, b) => Math.max(max, b.position),
              -1,
            ) + 1;
          const nextCopy = new Map<string, number>();
          const createdIds: string[] = [];

          for (const boardInput of input.boards) {
            const baseName = boardInput.name.trim();
            let name = baseName;
            if (existingNames.has(name)) {
              let n = nextCopy.get(baseName) ?? 1;
              do {
                name = `${baseName} (copy ${n++})`;
              } while (existingNames.has(name));
              nextCopy.set(baseName, n);
            }
            existingNames.add(name);

            const basePrefix = boardInput.keyPrefix ?? deriveKeyPrefix(name);
            const keyPrefix = resolveUniqueKeyPrefix(
              basePrefix,
              existingPrefixes,
            );
            existingPrefixes.add(keyPrefix);
            let taskCounter = 1;

            const createdBoard = await tx.board.create({
              data: {
                workspaceId,
                name,
                keyPrefix,
                position: nextPosition++,
                revision: 1,
                nextTaskNumber: 1,
              },
            });

            for (let cIdx = 0; cIdx < boardInput.columns.length; cIdx++) {
              const colInput = boardInput.columns[cIdx];
              const createdCol = await tx.column.create({
                data: {
                  boardId: createdBoard.id,
                  name: colInput.name.trim(),
                  normalizedName: normalizeColumnKey(colInput.name),
                  category: toPrismaCategory(
                    colInput.category ?? inferColumnCategory(colInput.name),
                  ),
                  position: cIdx,
                },
              });

              for (let tIdx = 0; tIdx < colInput.tasks.length; tIdx++) {
                const taskInput = colInput.tasks[tIdx];
                const taskKey = `${keyPrefix}-${taskCounter++}`;
                await tx.task.create({
                  data: {
                    boardId: createdBoard.id,
                    columnId: createdCol.id,
                    taskKey,
                    title: taskInput.title.trim(),
                    description: taskInput.description ?? "",
                    position: tIdx,
                    subtasks: {
                      create: taskInput.subtasks.map((s, sIdx) => ({
                        title: s.title.trim(),
                        isCompleted: s.isCompleted,
                        position: sIdx,
                      })),
                    },
                  },
                });
              }
            }

            await tx.board.update({
              where: { id: createdBoard.id },
              data: { nextTaskNumber: taskCounter },
            });
            createdIds.push(createdBoard.id);
          }

          await tx.importBatch.create({
            data: {
              workspaceId,
              idempotencyKey: input.idempotencyKey,
              createdBoardIds: createdIds,
            },
          });

          const createdBoards = await tx.board.findMany({
            where: { workspaceId, id: { in: createdIds } },
            orderBy: [{ position: "asc" }, { createdAt: "asc" }],
            include: boardInclude,
          });

          const activityEvent = await this.activity.record(tx, {
            workspaceId,
            actor,
            entityType: "board",
            entityId: createdIds[0] ?? workspaceId,
            action: "board.imported",
            changes: {
              count: createdBoards.length,
              names: createdBoards.map((b) => b.name),
            },
          });

          return {
            duplicate: false,
            boards: createdBoards.map(serializeBoard),
            activityEvent,
          };
        });
        break;
      } catch (error) {
        if (
          isBoardKeyPrefixUniqueError(error) &&
          attempt < MAX_PREFIX_RETRY_ATTEMPTS
        ) {
          continue;
        }
        throw error;
      }
    }

    if (!imported) {
      throw new ConflictException(
        "Could not allocate unique board prefixes for import. Please try again.",
      );
    }

    if (!imported.duplicate && imported.activityEvent) {
      for (const board of imported.boards) {
        this.realtime.emitBoardEvent({
          activityEvent: imported.activityEvent,
          workspaceId,
          boardId: board.id,
          boardRevision: board.revision,
          board,
          notifyWorkspace: true,
        });
      }
    }

    return {
      duplicate: imported.duplicate,
      boards: imported.boards,
    };
  }
}
