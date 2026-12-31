import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { z } from "zod";
import {
  REALTIME_EVENTS,
  type RealtimeSubscribeAckDto,
} from "../../../shared/contracts";
import { AccessPolicyService, type AuthenticatedActor } from "../auth/policies";
import { authenticateCredentials } from "../auth/session-auth.guard";
import { PrismaService } from "../prisma/prisma.service";
import { corsOriginCallback } from "./cors.util";
import {
  agentTokenRoom,
  boardRoom,
  RealtimeService,
  userRoom,
  workspaceRoom,
} from "./realtime.service";

const boardSubscribeSchema = z.object({
  boardId: z.string().trim().min(1),
});

const workspaceSubscribeSchema = z.object({
  workspaceId: z.string().trim().min(1),
});

interface AuthenticatedSocketData {
  actor: AuthenticatedActor;
  sessionId: string;
  subscribedBoards: Map<string, string>;
}

type AuthenticatedSocket = Socket<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  AuthenticatedSocketData
>;

@WebSocketGateway({
  cors: {
    origin: corsOriginCallback,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly realtime: RealtimeService,
  ) {}

  afterInit(server: Server): void {
    this.realtime.attachServer(server);

    // Authenticate every Socket.IO handshake against live PostgreSQL Session
    // or AgentToken BEFORE the connection is established.
    server.use((socket, next) => {
      const authToken =
        typeof socket.handshake.auth?.token === "string"
          ? socket.handshake.auth.token
          : undefined;
      const authorizationHeader =
        socket.handshake.headers.authorization ??
        (authToken
          ? authToken.startsWith("Bearer ")
            ? authToken
            : `Bearer ${authToken}`
          : undefined);

      void authenticateCredentials(this.prisma, {
        cookie: socket.handshake.headers.cookie,
        authorization: authorizationHeader,
      })
        .then(({ actor, sessionId }) => {
          const data = socket.data as AuthenticatedSocketData;
          data.actor = actor;
          data.sessionId = sessionId;
          data.subscribedBoards = new Map<string, string>();
          next();
        })
        .catch((err) => {
          const message =
            err instanceof UnauthorizedException
              ? err.message
              : "Authentication is required.";
          next(new Error(message));
        });
    });
  }

  handleConnection(socket: AuthenticatedSocket): void {
    const actor = socket.data?.actor;
    if (!actor) {
      socket.disconnect(true);
      return;
    }
    void socket.join(userRoom(actor.id));
    if (actor.agentTokenId) {
      void socket.join(agentTokenRoom(actor.agentTokenId));
    }
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_SUBSCRIBE)
  async handleBoardSubscribe(
    @ConnectedSocket() socket: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<RealtimeSubscribeAckDto> {
    const parsed = boardSubscribeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        error: "boardId is required.",
      };
    }

    const { boardId } = parsed.data;
    try {
      const { workspaceId } = await this.policy.requireBoardAccess(
        socket.data.actor,
        boardId,
        "board:read",
      );
      const board = await this.prisma.board.findUnique({
        where: { id: boardId },
        select: { revision: true },
      });
      if (!board) {
        return {
          ok: false,
          status: 404,
          error: `Board "${boardId}" was not found.`,
        };
      }

      await socket.join(boardRoom(boardId));
      socket.data.subscribedBoards.set(boardId, workspaceId);

      return {
        ok: true,
        boardId,
        workspaceId,
        boardRevision: board.revision,
      };
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return { ok: false, status: 403, error: error.message };
      }
      if (error instanceof NotFoundException) {
        return { ok: false, status: 404, error: error.message };
      }
      return {
        ok: false,
        status: 500,
        error: "Could not subscribe to board updates.",
      };
    }
  }

  @SubscribeMessage(REALTIME_EVENTS.BOARD_UNSUBSCRIBE)
  async handleBoardUnsubscribe(
    @ConnectedSocket() socket: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<RealtimeSubscribeAckDto> {
    const parsed = boardSubscribeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { ok: false, status: 400, error: "boardId is required." };
    }
    await socket.leave(boardRoom(parsed.data.boardId));
    socket.data.subscribedBoards.delete(parsed.data.boardId);
    return { ok: true, boardId: parsed.data.boardId };
  }

  @SubscribeMessage(REALTIME_EVENTS.WORKSPACE_SUBSCRIBE)
  async handleWorkspaceSubscribe(
    @ConnectedSocket() socket: AuthenticatedSocket,
    @MessageBody() rawBody: unknown,
  ): Promise<RealtimeSubscribeAckDto> {
    const parsed = workspaceSubscribeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { ok: false, status: 400, error: "workspaceId is required." };
    }

    const { workspaceId } = parsed.data;
    try {
      await this.policy.requireWorkspaceAccess(
        socket.data.actor,
        workspaceId,
        "board:read",
      );
      await socket.join(workspaceRoom(workspaceId));
      return { ok: true, workspaceId };
    } catch (error) {
      if (error instanceof ForbiddenException) {
        return { ok: false, status: 403, error: error.message };
      }
      if (error instanceof NotFoundException) {
        return { ok: false, status: 404, error: error.message };
      }
      return {
        ok: false,
        status: 500,
        error: "Could not subscribe to workspace updates.",
      };
    }
  }
}
