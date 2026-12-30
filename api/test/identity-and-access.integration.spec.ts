import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { WorkspaceRole } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { canPerform, type PolicyAction } from "../src/auth/policies";
import { PrismaService } from "../src/prisma/prisma.service";
import type { BoardDto } from "../../shared/contracts";

describe("Phase 2 Identity, workspaces, roles, invitations and activity", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const createdEmails: string[] = [];
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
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

  async function registerAgent(label: string) {
    const email = `${label}-${runId}@test.local`;
    createdEmails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/auth/register")
      .send({
        email,
        name: `User ${label}`,
        password: "strong-password-123",
        workspaceName: `${label} Workspace`,
      })
      .expect(201);
    return {
      agent,
      email,
      user: res.body.user as { id: string; email: string; name: string },
      workspace: res.body.workspaces[0] as {
        id: string;
        name: string;
        role: string;
      },
    };
  }

  test("unauthenticated requests are rejected with 401 and logout invalidates session", async () => {
    await request(app.getHttpServer()).get("/boards").expect(401);
    await request(app.getHttpServer()).get("/workspaces").expect(401);
    await request(app.getHttpServer()).get("/auth/me").expect(401);

    const { agent, email } = await registerAgent("session");
    const me = await agent.get("/auth/me").expect(200);
    expect(me.body.user.email).toBe(email);

    await agent.post("/auth/logout").expect(200);
    await agent.get("/auth/me").expect(401);
    await agent.get("/boards").expect(401);

    // Re-login works with valid credentials and rejects wrong password.
    await agent
      .post("/auth/login")
      .send({ email, password: "wrong-password" })
      .expect(401);
    await agent
      .post("/auth/login")
      .send({ email, password: "strong-password-123" })
      .expect(200);
    await agent.get("/auth/me").expect(200);
  });

  test("editor can update an invited board while viewer is denied writes; activity records actor and time", async () => {
    const owner = await registerAgent("owner");
    const editor = await registerAgent("editor");
    const viewer = await registerAgent("viewer");

    const board = (
      await owner.agent
        .post("/boards")
        .send({
          workspaceId: owner.workspace.id,
          name: "Shared Board",
          columns: [{ name: "Todo" }, { name: "Review" }],
        })
        .expect(201)
    ).body as BoardDto;

    const createdTask = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: board.columns[0].id,
        title: "Initial task",
        description: "Baseline",
        subtasks: [],
      })
      .expect(201);
    const taskId = createdTask.body.createdTaskId as string;
    const revAfterCreate = (createdTask.body.board as BoardDto).revision;

    // Invite editor & viewer.
    const editorInv = await owner.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: editor.email, role: "editor", expiresInHours: 24 })
      .expect(201);
    const viewerInv = await owner.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: viewer.email, role: "viewer", expiresInHours: 24 })
      .expect(201);

    // Wrong email cannot accept another person's invitation.
    await viewer.agent
      .post("/invitations/accept")
      .send({ token: editorInv.body.token })
      .expect(403);

    await editor.agent
      .post("/invitations/accept")
      .send({ token: editorInv.body.token })
      .expect(200);
    await viewer.agent
      .post("/invitations/accept")
      .send({ token: viewerInv.body.token })
      .expect(200);

    // Accepted invitation cannot be reused.
    await editor.agent
      .post("/invitations/accept")
      .send({ token: editorInv.body.token })
      .expect(410);

    // Editor can update task and move it, but cannot delete the board or manage members.
    const afterEdit = (
      await editor.agent
        .patch(`/tasks/${taskId}`)
        .send({
          title: "Updated by editor",
          expectedBoardRevision: revAfterCreate,
        })
        .expect(200)
    ).body as BoardDto;
    expect(afterEdit.columns[0].tasks[0].title).toBe("Updated by editor");

    await editor.agent.delete(`/boards/${board.id}`).expect(403);
    await editor.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: "nobody@test.local", role: "viewer" })
      .expect(403);

    // Viewer can read board, but receives 403 Forbidden for any write.
    await viewer.agent.get(`/boards/${board.id}`).expect(200);
    await viewer.agent
      .patch(`/tasks/${taskId}`)
      .send({
        title: "Viewer illegal edit",
        expectedBoardRevision: afterEdit.revision,
      })
      .expect(403);
    await viewer.agent
      .post(`/tasks/${taskId}/move`)
      .send({
        targetColumnId: board.columns[1].id,
        beforeTaskId: null,
        expectedBoardRevision: afterEdit.revision,
      })
      .expect(403);
    await viewer.agent.delete(`/tasks/${taskId}`).expect(403);

    // Activity log records actor and timestamp for the editor's task edit.
    const activityRes = await owner.agent
      .get(`/boards/${board.id}/activity`)
      .expect(200);
    const editEvent = (
      activityRes.body.events as Array<{
        action: string;
        actorUserId: string;
        actorLabel: string;
        createdAt: string;
        changes: Record<string, unknown>;
      }>
    ).find((e) => e.action === "task.updated");

    expect(editEvent).toBeDefined();
    expect(editEvent!.actorUserId).toBe(editor.user.id);
    expect(editEvent!.actorLabel).toContain(editor.email);
    expect(Date.parse(editEvent!.createdAt)).not.toBeNaN();
    expect(editEvent!.changes).toMatchObject({
      title: { from: "Initial task", to: "Updated by editor" },
    });
  });

  test("guessing an ID from another workspace reveals nothing and revoking membership removes access immediately", async () => {
    const owner = await registerAgent("iso-owner");
    const collaborator = await registerAgent("iso-collab");
    const outsider = await registerAgent("iso-outsider");

    const privateBoard = (
      await owner.agent
        .post("/boards")
        .send({
          workspaceId: owner.workspace.id,
          name: "Top Secret Board",
          columns: [{ name: "Todo" }],
        })
        .expect(201)
    ).body as BoardDto;

    const taskRes = await owner.agent
      .post(`/boards/${privateBoard.id}/tasks`)
      .send({
        columnId: privateBoard.columns[0].id,
        title: "Confidential card",
        description: "Do not leak",
        subtasks: [],
      })
      .expect(201);
    const taskId = taskRes.body.createdTaskId as string;
    const rev = (taskRes.body.board as BoardDto).revision;

    // Outsider guessing real boardId & taskId gets 404 (cannot read or modify).
    await outsider.agent.get(`/boards/${privateBoard.id}`).expect(404);
    await outsider.agent
      .patch(`/tasks/${taskId}`)
      .send({ title: "Hacked", expectedBoardRevision: rev })
      .expect(404);
    await outsider.agent
      .post(`/tasks/${taskId}/move`)
      .send({
        targetColumnId: privateBoard.columns[0].id,
        beforeTaskId: null,
        expectedBoardRevision: rev,
      })
      .expect(404);
    await outsider.agent.delete(`/tasks/${taskId}`).expect(404);

    // Invite collaborator, confirm access, then revoke membership and verify immediate denial.
    const inv = await owner.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: collaborator.email, role: "editor", expiresInHours: 24 })
      .expect(201);
    await collaborator.agent
      .post("/invitations/accept")
      .send({ token: inv.body.token })
      .expect(200);
    await collaborator.agent.get(`/boards/${privateBoard.id}`).expect(200);

    await owner.agent
      .delete(
        `/workspaces/${owner.workspace.id}/members/${collaborator.user.id}`,
      )
      .expect(200);

    // Immediately denied on the very next request.
    await collaborator.agent.get(`/boards/${privateBoard.id}`).expect(404);
    await collaborator.agent
      .patch(`/tasks/${taskId}`)
      .send({ title: "Post-revocation edit", expectedBoardRevision: rev })
      .expect(404);
  });

  test("expired and revoked invitations cannot be used", async () => {
    const owner = await registerAgent("exp-owner");
    const invitee = await registerAgent("exp-invitee");

    const invRes = await owner.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: invitee.email, role: "editor", expiresInHours: 1 })
      .expect(201);
    const invId = invRes.body.invitation.id as string;
    const rawToken = invRes.body.token as string;

    // Force expiresAt into the past to test expiration deterministically.
    await prisma.invitation.update({
      where: { id: invId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await invitee.agent
      .post("/invitations/accept")
      .send({ token: rawToken })
      .expect(410);

    // Revoked invitation also fails with 410.
    const inv2 = await owner.agent
      .post(`/workspaces/${owner.workspace.id}/invitations`)
      .send({ email: invitee.email, role: "viewer", expiresInHours: 24 })
      .expect(201);
    await owner.agent
      .delete(
        `/workspaces/${owner.workspace.id}/invitations/${inv2.body.invitation.id}`,
      )
      .expect(200);
    await invitee.agent
      .post("/invitations/accept")
      .send({ token: inv2.body.token })
      .expect(410);
  });

  test("reusable policy helper treats agent scopes as a narrower subset of the user role", () => {
    const readOnlyAgentScopes = new Set<PolicyAction>([
      "workspace:read",
      "board:read",
      "task:read",
    ]);
    expect(canPerform(WorkspaceRole.OWNER, "board:delete")).toBe(true);
    expect(
      canPerform(WorkspaceRole.OWNER, "board:delete", readOnlyAgentScopes),
    ).toBe(false);
    expect(
      canPerform(WorkspaceRole.OWNER, "task:write", readOnlyAgentScopes),
    ).toBe(false);
    expect(
      canPerform(WorkspaceRole.OWNER, "task:read", readOnlyAgentScopes),
    ).toBe(true);

    // Even if an agent token claims task:write, a VIEWER user cannot escalate.
    const writeAgentScopes = new Set<PolicyAction>(["task:read", "task:write"]);
    expect(
      canPerform(WorkspaceRole.VIEWER, "task:write", writeAgentScopes),
    ).toBe(false);
  });
});
