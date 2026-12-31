import { Injectable } from "@nestjs/common";
import type { Server } from "socket.io";
import {
  REALTIME_EVENTS,
  type ActivityEventDto,
  type BoardDto,
  type RealtimeAccessRevokedDto,
  type RealtimeBoardEventDto,
  type TaskCommentDto,
  type WorkspaceRoleDto,
} from "../../../shared/contracts";

export interface BoardEventEmission {
  activityEvent: ActivityEventDto;
  workspaceId: string;
  boardId: string;
  boardRevision: number | null;
  board?: BoardDto;
  deletedBoardId?: string;
  comment?: TaskCommentDto;
  notifyWorkspace?: boolean;
}

export function boardRoom(boardId: string): string {
  return `board:${boardId}`;
}

export function workspaceRoom(workspaceId: string): string {
  return `workspace:${workspaceId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function agentTokenRoom(tokenId: string): string {
  return `agent_token:${tokenId}`;
}

@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  attachServer(server: Server): void {
    this.server = server;
  }

  /**
   * Emits a real-time event ONLY after its corresponding `ActivityEvent`
   * has been durably committed to PostgreSQL.
   */
  emitBoardEvent(params: BoardEventEmission): void {
    if (!this.server) return;

    const envelope: RealtimeBoardEventDto = {
      eventId: params.activityEvent.id,
      workspaceId: params.workspaceId,
      boardId: params.boardId,
      boardRevision: params.boardRevision,
      action: params.activityEvent.action,
      actorType: params.activityEvent.actorType,
      actorLabel: params.activityEvent.actorLabel,
      createdAt: params.activityEvent.createdAt,
      payload: {
        ...(params.board ? { board: params.board } : {}),
        ...(params.deletedBoardId
          ? { deletedBoardId: params.deletedBoardId }
          : {}),
        ...(params.comment ? { comment: params.comment } : {}),
        activityEvent: params.activityEvent,
      },
    };

    this.server
      .to(boardRoom(params.boardId))
      .emit(REALTIME_EVENTS.BOARD_EVENT, envelope);

    if (params.notifyWorkspace) {
      this.server
        .to(workspaceRoom(params.workspaceId))
        .emit(REALTIME_EVENTS.WORKSPACE_EVENT, envelope);
    }
  }

  /**
   * Immediately removes all sockets belonging to `userId` from the workspace
   * room and every board room belonging to that workspace, then notifies them.
   */
  async revokeUserWorkspaceAccess(
    workspaceId: string,
    userId: string,
  ): Promise<void> {
    if (!this.server) return;

    const sockets = await this.server.in(userRoom(userId)).fetchSockets();
    const notice: RealtimeAccessRevokedDto = {
      workspaceId,
      userId,
      reason: "membership_removed",
    };

    for (const socket of sockets) {
      socket.leave(workspaceRoom(workspaceId));
      const subscribed = socket.data?.subscribedBoards as
        | Map<string, string>
        | undefined;
      if (subscribed) {
        for (const [bId, wsId] of Array.from(subscribed.entries())) {
          if (wsId === workspaceId) {
            socket.leave(boardRoom(bId));
            subscribed.delete(bId);
          }
        }
      }
      socket.emit(REALTIME_EVENTS.ACCESS_REVOKED, notice);
    }
  }

  notifyUserRoleChanged(
    workspaceId: string,
    userId: string,
    role: WorkspaceRoleDto,
  ): void {
    if (!this.server) return;
    const notice: RealtimeAccessRevokedDto = {
      workspaceId,
      userId,
      reason: "role_changed",
      role,
    };
    this.server
      .to(userRoom(userId))
      .emit(REALTIME_EVENTS.ACCESS_REVOKED, notice);
  }

  async revokeAgentTokenSockets(tokenId: string): Promise<void> {
    if (!this.server) return;
    const sockets = await this.server
      .in(agentTokenRoom(tokenId))
      .fetchSockets();
    for (const socket of sockets) {
      socket.disconnect(true);
    }
  }
}
