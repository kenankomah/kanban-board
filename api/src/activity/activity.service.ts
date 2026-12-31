import { Injectable } from "@nestjs/common";
import { ActorType, type Prisma } from "@prisma/client";
import type {
  ActivityEventDto,
  ActorTypeDto,
} from "../../../shared/contracts";
import { PrismaService } from "../prisma/prisma.service";
import type { AuthenticatedActor } from "../auth/policies";

type DbClient = PrismaService | Prisma.TransactionClient;

function fromPrismaActorType(type: ActorType): ActorTypeDto {
  switch (type) {
    case ActorType.AGENT:
      return "agent";
    case ActorType.SYSTEM:
      return "system";
    default:
      return "user";
  }
}

export interface RecordActivityParams {
  workspaceId: string;
  boardId?: string | null;
  taskId?: string | null;
  actor: AuthenticatedActor;
  entityType:
    | "workspace"
    | "board"
    | "task"
    | "subtask"
    | "comment"
    | "agent_token"
    | "document"
    | "membership"
    | "invitation";
  entityId: string;
  action: string;
  changes?: Record<string, unknown>;
}

@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    db: DbClient,
    params: RecordActivityParams,
  ): Promise<ActivityEventDto> {
    const isSystemActor = params.actor.actorType === ActorType.SYSTEM;
    const created = await db.activityEvent.create({
      data: {
        workspaceId: params.workspaceId,
        boardId: params.boardId ?? null,
        taskId: params.taskId ?? null,
        actorUserId: isSystemActor ? null : params.actor.id,
        actorType: params.actor.actorType,
        actorLabel: isSystemActor
          ? params.actor.name
          : `${params.actor.name} (${params.actor.email})`,
        entityType: params.entityType,
        entityId: params.entityId,
        action: params.action,
        changes: (params.changes ?? {}) as Prisma.InputJsonValue,
      },
    });
    return this.serialize(created);
  }

  async listWorkspaceEvents(
    workspaceId: string,
    limit = 50,
  ): Promise<ActivityEventDto[]> {
    const events = await this.prisma.activityEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 100),
    });
    return events.map((event) => this.serialize(event));
  }

  async listBoardEvents(
    workspaceId: string,
    boardId: string,
    limit = 50,
  ): Promise<ActivityEventDto[]> {
    const events = await this.prisma.activityEvent.findMany({
      where: { workspaceId, boardId },
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 100),
    });
    return events.map((event) => this.serialize(event));
  }

  private serialize(event: {
    id: string;
    workspaceId: string;
    boardId: string | null;
    taskId: string | null;
    actorUserId: string | null;
    actorType: ActorType;
    actorLabel: string;
    entityType: string;
    entityId: string;
    action: string;
    changes: Prisma.JsonValue;
    createdAt: Date;
  }): ActivityEventDto {
    const changes =
      typeof event.changes === "object" &&
      event.changes !== null &&
      !Array.isArray(event.changes)
        ? (event.changes as Record<string, unknown>)
        : {};
    return {
      id: event.id,
      workspaceId: event.workspaceId,
      boardId: event.boardId,
      taskId: event.taskId,
      actorUserId: event.actorUserId,
      actorType: fromPrismaActorType(event.actorType),
      actorLabel: event.actorLabel,
      entityType: event.entityType,
      entityId: event.entityId,
      action: event.action,
      changes,
      createdAt: event.createdAt.toISOString(),
    };
  }
}
