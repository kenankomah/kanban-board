import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { io, type Socket } from "socket.io-client";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  REALTIME_EVENTS,
  type BoardDto,
  type CreateAgentTokenResponse,
  type RealtimeAccessRevokedDto,
  type RealtimeBoardEventDto,
  type RealtimeSubscribeAckDto,
} from "../../shared/contracts";

function waitForEvent<T>(
  socket: Socket,
  eventName: string,
  predicate: (data: T) => boolean = () => true,
  timeoutMs = 6000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timed out waiting for socket event "${eventName}".`));
    }, timeoutMs);

    const handler = (data: T) => {
      if (predicate(data)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(data);
      }
    };

    socket.on(eventName, handler);
  });
}

function connectSocket(
  url: string,
  options: { cookie?: string; token?: string } = {},
): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const extraHeaders: Record<string, string> = {};
    if (options.cookie) extraHeaders.cookie = options.cookie;
    if (options.token) extraHeaders.authorization = `Bearer ${options.token}`;

    const socket = io(url, {
      transports: ["websocket"],
      reconnection: false,
      extraHeaders,
    });

    const onConnect = () => {
      socket.off("connect_error", onError);
      resolve(socket);
    };
    const onError = (err: Error) => {
      socket.off("connect", onConnect);
      socket.close();
      reject(err);
    };

    socket.once("connect", onConnect);
    socket.once("connect_error", onError);
  });
}

function emitWithAck<T>(
  socket: Socket,
  eventName: string,
  payload: unknown,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Ack timeout for "${eventName}"`)),
      5000,
    );
    socket.emit(eventName, payload, (ack: T) => {
      clearTimeout(timer);
      resolve(ack);
    });
  });
}

describe("Phase 5 Real-Time Collaboration with Socket.IO", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const createdEmails: string[] = [];
  const openSockets: Socket[] = [];
  let app: INestApplication;
  let prisma: PrismaService;
  let serverUrl = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.listen(0, "127.0.0.1");
    const addr = app.getHttpServer().address();
    if (!addr || typeof addr === "string") {
      throw new Error("Could not determine listening port.");
    }
    serverUrl = `http://127.0.0.1:${addr.port}`;
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    for (const sock of openSockets) {
      sock.close();
    }
    if (prisma && createdEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: createdEmails } },
        include: { memberships: { select: { workspaceId: true } } },
      });
      const workspaceIds = Array.from(
        new Set(users.flatMap((u) => u.memberships.map((m) => m.workspaceId))),
      );
      if (workspaceIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: workspaceIds } },
        });
      }
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
    if (app) {
      await app.close();
    }
  });

  async function registerUser(label: string) {
    const email = `p5-${label}-${runId}@test.local`;
    createdEmails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/auth/register")
      .send({
        email,
        name: `P5 ${label}`,
        password: "strong-password-123",
      })
      .expect(201);

    const setCookieHeader = res.headers["set-cookie"] as
      | string[]
      | string
      | undefined;
    const rawCookie = Array.isArray(setCookieHeader)
      ? setCookieHeader[0]
      : setCookieHeader ?? "";
    const cookie = rawCookie.split(";")[0];

    return {
      agent,
      email,
      cookie,
      userId: res.body.user.id as string,
      workspaceId: res.body.workspaces[0].id as string,
    };
  }

  test("rejects unauthenticated handshakes and blocks unauthorized board subscriptions", async () => {
    await expect(connectSocket(serverUrl)).rejects.toThrow(/Authentication/i);
    await expect(
      connectSocket(serverUrl, { token: "folio_pat_invalid" }),
    ).rejects.toThrow(/invalid|revoked|expired/i);

    const owner = await registerUser("auth-owner");
    const outsider = await registerUser("auth-outsider");

    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Private Realtime Board",
        columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;

    const outsiderSocket = await connectSocket(serverUrl, {
      cookie: outsider.cookie,
    });
    openSockets.push(outsiderSocket);

    const subAck = await emitWithAck<RealtimeSubscribeAckDto>(
      outsiderSocket,
      REALTIME_EVENTS.BOARD_SUBSCRIBE,
      { boardId: board.id },
    );
    expect(subAck.ok).toBe(false);
    if (!subAck.ok) {
      expect(subAck.status).toBe(404);
    }

    const leakedEvents: RealtimeBoardEventDto[] = [];
    outsiderSocket.on(REALTIME_EVENTS.BOARD_EVENT, (ev: RealtimeBoardEventDto) => {
      leakedEvents.push(ev);
    });

    await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: board.columns[0].id, title: "Secret Task" })
      .expect(201);

    await new Promise((r) => setTimeout(r, 250));
    expect(leakedEvents).toHaveLength(0);
  });

  test("persists ActivityEvent before emitting board events (human & agent) and immediately revokes subscriptions on membership removal", async () => {
    const owner = await registerUser("rt-owner");
    const member = await registerUser("rt-member");

    // Invite member as editor
    const inv = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/invitations`)
      .send({ email: member.email, role: "editor" })
      .expect(201);
    await member.agent
      .post("/invitations/accept")
      .send({ token: inv.body.token })
      .expect(200);

    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Live Collab Board",
        columns: [
          { name: "Todo" },
          { name: "Doing" },
          { name: "Review" },
          { name: "Done" },
        ],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;
    const todoCol = board.columns.find((c) => c.category === "todo")!;

    // Connect member socket & subscribe to board + workspace
    const memberSocket = await connectSocket(serverUrl, {
      cookie: member.cookie,
    });
    openSockets.push(memberSocket);

    const wsAck = await emitWithAck<RealtimeSubscribeAckDto>(
      memberSocket,
      REALTIME_EVENTS.WORKSPACE_SUBSCRIBE,
      { workspaceId: owner.workspaceId },
    );
    expect(wsAck.ok).toBe(true);

    const boardAck = await emitWithAck<RealtimeSubscribeAckDto>(
      memberSocket,
      REALTIME_EVENTS.BOARD_SUBSCRIBE,
      { boardId: board.id },
    );
    expect(boardAck.ok).toBe(true);
    if (boardAck.ok) {
      expect(boardAck.boardRevision).toBe(1);
    }

    // 1. Human owner creates a task -> member receives board:event with persisted ActivityEvent
    const createdPromise = waitForEvent<RealtimeBoardEventDto>(
      memberSocket,
      REALTIME_EVENTS.BOARD_EVENT,
      (ev) => ev.action === "task.created",
    );
    const createRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: todoCol.id, title: "Realtime sync task", priority: "high" })
      .expect(201);
    const taskId = createRes.body.createdTaskId as string;

    const createdEvent = await createdPromise;
    expect(createdEvent.boardId).toBe(board.id);
    expect(createdEvent.boardRevision).toBe(2);
    expect(createdEvent.actorType).toBe("user");
    expect(createdEvent.payload.board?.revision).toBe(2);

    // Verify ActivityEvent was already persisted in PostgreSQL before emit
    const persistedRow = await prisma.activityEvent.findUnique({
      where: { id: createdEvent.eventId },
    });
    expect(persistedRow).not.toBeNull();
    expect(persistedRow?.action).toBe("task.created");

    // 2. Mint an agent token, claim & submit_for_review -> member receives live agent-attributed events
    const tokRes = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .send({
        name: "Cursor Realtime Agent",
        scopes: [
          "board:read",
          "task:read",
          "task:claim",
          "task:comment",
          "task:submit_review",
        ],
      })
      .expect(201);
    const agentBearer = `Bearer ${(tokRes.body as CreateAgentTokenResponse).token}`;

    const claimEventPromise = waitForEvent<RealtimeBoardEventDto>(
      memberSocket,
      REALTIME_EVENTS.BOARD_EVENT,
      (ev) => ev.action === "task.claimed",
    );
    await request(app.getHttpServer())
      .post(`/tasks/${taskId}/claim`)
      .set("Authorization", agentBearer)
      .send({ agentName: "Cursor Realtime Agent" })
      .expect(200);

    const claimEvent = await claimEventPromise;
    expect(claimEvent.actorType).toBe("agent");
    expect(claimEvent.boardRevision).toBe(3);
    const persistedClaim = await prisma.activityEvent.findUnique({
      where: { id: claimEvent.eventId },
    });
    expect(persistedClaim?.actorType).toBe("AGENT");

    const reviewEventPromise = waitForEvent<RealtimeBoardEventDto>(
      memberSocket,
      REALTIME_EVENTS.BOARD_EVENT,
      (ev) => ev.action === "task.submitted_for_review",
    );
    await request(app.getHttpServer())
      .post(`/tasks/${taskId}/submit-for-review`)
      .set("Authorization", agentBearer)
      .send({
        summary: "Implemented real-time sync.",
        testsRun: ["npm run api:test"],
        evidence: ["All sockets green"],
      })
      .expect(200);

    const reviewEvent = await reviewEventPromise;
    expect(reviewEvent.actorType).toBe("agent");
    expect(reviewEvent.boardRevision).toBe(4);
    expect(reviewEvent.payload.comment?.body).toContain(
      "Implemented real-time sync.",
    );

    // 3. Role downgrade emits access:revoked with reason=role_changed
    const roleChangedPromise = waitForEvent<RealtimeAccessRevokedDto>(
      memberSocket,
      REALTIME_EVENTS.ACCESS_REVOKED,
      (notice) => notice.reason === "role_changed",
    );
    await owner.agent
      .patch(`/workspaces/${owner.workspaceId}/members/${member.userId}`)
      .send({ role: "viewer" })
      .expect(200);
    const roleNotice = await roleChangedPromise;
    expect(roleNotice.role).toBe("viewer");

    // 4. Membership removal immediately revokes board & workspace room subscriptions
    const removedPromise = waitForEvent<RealtimeAccessRevokedDto>(
      memberSocket,
      REALTIME_EVENTS.ACCESS_REVOKED,
      (notice) => notice.reason === "membership_removed",
    );
    await owner.agent
      .delete(`/workspaces/${owner.workspaceId}/members/${member.userId}`)
      .expect(200);
    const removedNotice = await removedPromise;
    expect(removedNotice.workspaceId).toBe(owner.workspaceId);

    // Subsequent board mutations MUST NOT reach the removed member's still-open socket
    const postRevokeEvents: RealtimeBoardEventDto[] = [];
    memberSocket.on(REALTIME_EVENTS.BOARD_EVENT, (ev: RealtimeBoardEventDto) => {
      postRevokeEvents.push(ev);
    });
    memberSocket.on(
      REALTIME_EVENTS.WORKSPACE_EVENT,
      (ev: RealtimeBoardEventDto) => {
        postRevokeEvents.push(ev);
      },
    );

    await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: todoCol.id, title: "Post-revocation private task" })
      .expect(201);

    await new Promise((r) => setTimeout(r, 250));
    expect(postRevokeEvents).toHaveLength(0);

    // Attempting to re-subscribe returns 404
    const resubAck = await emitWithAck<RealtimeSubscribeAckDto>(
      memberSocket,
      REALTIME_EVENTS.BOARD_SUBSCRIBE,
      { boardId: board.id },
    );
    expect(resubAck.ok).toBe(false);
    if (!resubAck.ok) {
      expect(resubAck.status).toBe(404);
    }
  });
});
