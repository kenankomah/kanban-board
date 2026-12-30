import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import type {
  AgentTokenDto,
  BoardDto,
  ClaimTaskResponse,
  CreateAgentTokenResponse,
  NextTaskResponse,
  SubmitForReviewResponse,
  TaskCommentDto,
  TaskDependenciesResponse,
  TaskDetailDto,
} from "../../shared/contracts";

describe("Phase 4 Agent Tokens, Task Workflow & Human-Review Boundary", () => {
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

  async function registerUser(label: string) {
    const email = `p4-${label}-${runId}@test.local`;
    createdEmails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/auth/register")
      .send({
        email,
        name: `P4 ${label}`,
        password: "strong-password-123",
      })
      .expect(201);
    return {
      agent,
      email,
      userId: res.body.user.id as string,
      workspaceId: res.body.workspaces[0].id as string,
    };
  }

  test("deterministic get_next_task, atomic racing claim_task, comments, submit_for_review, and human-review boundary", async () => {
    const owner = await registerUser("owner");
    const outsider = await registerUser("outsider");

    // Create board with Todo, Doing, Done (intentionally omitting Review to verify auto-creation)
    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Agent Delivery",
        columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;
    const todoCol = board.columns.find((c) => c.category === "todo")!;
    const doneCol = board.columns.find((c) => c.category === "done")!;

    // Create three tasks: low-priority unblocked, high-priority unblocked, urgent blocked by low-priority
    const tLowRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: todoCol.id,
        title: "Low priority prerequisite",
        priority: "low",
        subtasks: [{ title: "Complete prerequisite", isCompleted: false }],
      })
      .expect(201);
    const lowTaskId = tLowRes.body.createdTaskId as string;

    const tHighRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: todoCol.id,
        title: "High priority unblocked work",
        priority: "high",
        acceptanceCriteria: ["Passes all unit tests"],
        subtasks: [{ title: "Implement feature", isCompleted: false }],
      })
      .expect(201);
    const highTaskId = tHighRes.body.createdTaskId as string;

    const tUrgentBlockedRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: todoCol.id,
        title: "Urgent task blocked by low priority task",
        priority: "urgent",
        subtasks: [{ title: "Run after prereq", isCompleted: false }],
      })
      .expect(201);
    const urgentBlockedTaskId = tUrgentBlockedRes.body.createdTaskId as string;

    // Wire dependency: urgentBlockedTask depends on lowTask
    await prisma.taskDependency.create({
      data: {
        boardId: board.id,
        taskId: urgentBlockedTaskId,
        dependsOnTaskId: lowTaskId,
      },
    });

    // Mint a scoped coding-agent token as owner
    const tokenRes = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .send({
        name: "Cursor Coding Agent",
        scopes: [
          "board:read",
          "task:read",
          "task:claim",
          "task:comment",
          "task:submit_review",
          "task:write",
        ],
        expiresInDays: 7,
      })
      .expect(201);
    const minted = tokenRes.body as CreateAgentTokenResponse;
    expect(minted.token.startsWith("folio_pat_")).toBe(true);
    const bearer = `Bearer ${minted.token}`;

    // Outsider board cannot be accessed by owner's workspace-scoped agent token -> 404
    const outsiderBoardRes = await outsider.agent
      .post("/boards")
      .send({
        workspaceId: outsider.workspaceId,
        name: "Private Outsider Board",
        columns: [{ name: "Todo" }],
      })
      .expect(201);
    await request(app.getHttpServer())
      .get(`/boards/${outsiderBoardRes.body.id}`)
      .set("Authorization", bearer)
      .expect(404);

    // Agent token cannot mint another agent token (assertHumanActor -> 403)
    await request(app.getHttpServer())
      .post(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .set("Authorization", bearer)
      .send({ name: "Nested Token", scopes: ["board:read"] })
      .expect(403);

    // get_next_task skips urgent blocked task and selects high-priority unblocked task
    const nextRes = await request(app.getHttpServer())
      .get(`/boards/${board.id}/next-task`)
      .set("Authorization", bearer)
      .expect(200);
    const nextPayload = nextRes.body as NextTaskResponse;
    expect(nextPayload.eligibleCount).toBe(2);
    expect(nextPayload.task?.id).toBe(highTaskId);

    // get_task_dependencies confirms urgentBlockedTask is blocked by lowTask
    const depRes = await request(app.getHttpServer())
      .get(`/tasks/${urgentBlockedTaskId}/dependencies`)
      .set("Authorization", bearer)
      .expect(200);
    const depPayload = depRes.body as TaskDependenciesResponse;
    expect(depPayload.isBlocked).toBe(true);
    expect(depPayload.blockedBy).toHaveLength(1);
    expect(depPayload.blockedBy[0].id).toBe(lowTaskId);

    // Claiming a blocked task fails with 409 Conflict
    await request(app.getHttpServer())
      .post(`/tasks/${urgentBlockedTaskId}/claim`)
      .set("Authorization", bearer)
      .send({ agentName: "Agent Alpha" })
      .expect(409);

    // Race two concurrent claim_task requests on the same unblocked task -> exact 1x 200 and 1x 409
    const [claimA, claimB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/tasks/${highTaskId}/claim`)
        .set("Authorization", bearer)
        .send({ agentName: "Agent Alpha" }),
      request(app.getHttpServer())
        .post(`/tasks/${highTaskId}/claim`)
        .set("Authorization", bearer)
        .send({ agentName: "Agent Beta" }),
    ]);
    const statuses = [claimA.status, claimB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const winner = (claimA.status === 200 ? claimA.body : claimB.body) as ClaimTaskResponse;
    expect(winner.task.columnCategory).toBe("in_progress");
    expect(winner.task.assigneeType).toBe("agent");
    expect(winner.task.assigneeLabel).toMatch(/^Agent (Alpha|Beta)$/);

    // Human-review boundary: agent CANNOT move_task, update_task, or create_task into DONE -> 403
    await request(app.getHttpServer())
      .post(`/tasks/${highTaskId}/move`)
      .set("Authorization", bearer)
      .send({
        targetColumnId: doneCol.id,
        beforeTaskId: null,
        expectedBoardRevision: winner.board.revision,
      })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/tasks/${highTaskId}`)
      .set("Authorization", bearer)
      .send({
        columnId: doneCol.id,
        expectedBoardRevision: winner.board.revision,
      })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/boards/${board.id}/tasks`)
      .set("Authorization", bearer)
      .send({
        columnId: doneCol.id,
        title: "Sneak into Done",
      })
      .expect(403);

    // Add comment as agent
    const commentRes = await request(app.getHttpServer())
      .post(`/tasks/${highTaskId}/comments`)
      .set("Authorization", bearer)
      .send({ body: "Implemented logic and added unit tests." })
      .expect(201);
    const createdComment = commentRes.body as TaskCommentDto;
    expect(createdComment.authorType).toBe("agent");

    // Submit for review -> auto-creates Review column, moves card to REVIEW, logs structured evidence
    const reviewRes = await request(app.getHttpServer())
      .post(`/tasks/${highTaskId}/submit-for-review`)
      .set("Authorization", bearer)
      .send({
        summary: "Feature complete with full test coverage.",
        testsRun: ["npm test", "npm run api:test"],
        evidence: ["All 24 unit tests passing"],
      })
      .expect(200);
    const reviewPayload = reviewRes.body as SubmitForReviewResponse;
    expect(reviewPayload.task.columnCategory).toBe("review");
    expect(reviewPayload.comment.body).toContain("Feature complete");
    expect(reviewPayload.comment.body).toContain("npm run api:test");

    // Verify task detail returns comments & review status
    const detailRes = await request(app.getHttpServer())
      .get(`/tasks/${highTaskId}`)
      .set("Authorization", bearer)
      .expect(200);
    const detail = detailRes.body as TaskDetailDto;
    expect(detail.columnCategory).toBe("review");
    expect(detail.comments).toHaveLength(2);

    // Human reviewer CAN approve and move the task to DONE
    await owner.agent
      .post(`/tasks/${highTaskId}/move`)
      .send({
        targetColumnId: doneCol.id,
        beforeTaskId: null,
        expectedBoardRevision: reviewPayload.board.revision,
      })
      .expect(200);

    // Token revocation immediately blocks subsequent requests -> 401
    await owner.agent
      .delete(`/workspaces/${owner.workspaceId}/agent-tokens/${minted.agentToken.id}`)
      .expect(200);

    await request(app.getHttpServer())
      .get("/boards")
      .set("Authorization", bearer)
      .expect(401);

    // Token list shows revokedAt and lastUsedAt
    const listRes = await owner.agent
      .get(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .expect(200);
    const tokens = listRes.body as AgentTokenDto[];
    const revokedToken = tokens.find((t) => t.id === minted.agentToken.id);
    expect(revokedToken?.revokedAt).not.toBeNull();
    expect(revokedToken?.lastUsedAt).not.toBeNull();
  });

  test("read-only scoped tokens and viewer role narrowing prevent mutations", async () => {
    const owner = await registerUser("scope-owner");
    const viewer = await registerUser("scope-viewer");

    // Invite viewer into owner's workspace
    const inv = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/invitations`)
      .send({ email: viewer.email, role: "viewer" })
      .expect(201);
    await viewer.agent
      .post("/invitations/accept")
      .send({ token: inv.body.token })
      .expect(200);

    // Viewer cannot mint a token with write/claim scopes -> 403
    await viewer.agent
      .post(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .send({ name: "Escalated Viewer Token", scopes: ["board:read", "task:claim"] })
      .expect(403);

    // Owner mints a read-only agent token
    const roRes = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/agent-tokens`)
      .send({ name: "Read-Only Inspector", scopes: ["board:read", "task:read"] })
      .expect(201);
    const roBearer = `Bearer ${roRes.body.token}`;

    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Read-Only Scope Check",
        columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;
    const todoCol = board.columns[0];

    const taskRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: todoCol.id, title: "Inspectable Card" })
      .expect(201);
    const taskId = taskRes.body.createdTaskId as string;

    // Reads succeed
    await request(app.getHttpServer())
      .get("/boards")
      .set("Authorization", roBearer)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/boards/${board.id}/next-task`)
      .set("Authorization", roBearer)
      .expect(200);
    await request(app.getHttpServer())
      .get(`/tasks/${taskId}`)
      .set("Authorization", roBearer)
      .expect(200);

    // All mutations denied with 403
    await request(app.getHttpServer())
      .post(`/tasks/${taskId}/claim`)
      .set("Authorization", roBearer)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .post(`/tasks/${taskId}/comments`)
      .set("Authorization", roBearer)
      .send({ body: "Should be blocked" })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/tasks/${taskId}/submit-for-review`)
      .set("Authorization", roBearer)
      .send({ summary: "Should be blocked", testsRun: [], evidence: [] })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/boards/${board.id}/tasks`)
      .set("Authorization", roBearer)
      .send({ columnId: todoCol.id, title: "Should be blocked" })
      .expect(403);
  });
});
