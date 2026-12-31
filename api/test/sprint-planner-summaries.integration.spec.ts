import "reflect-metadata";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import { SummarySchedulerService } from "../src/planner/summary-scheduler.service";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const session = list.find((c) => c.startsWith("kanban_session="));
  if (!session) throw new Error("Missing kanban_session cookie");
  return session.split(";")[0];
}

describe("Phase 8 — AI Sprint Planner & Automated Summaries (PostgreSQL integration)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let scheduler: SummarySchedulerService;

  const tag = `p8-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const ownerEmail = `${tag}-owner@test.local`;
  const viewerEmail = `${tag}-viewer@test.local`;
  const outsiderEmail = `${tag}-outsider@test.local`;

  let ownerCookie = "";
  let viewerCookie = "";
  let outsiderCookie = "";
  let workspaceId = "";
  let boardId = "";
  let backlogColId = "";
  let todoColId = "";
  let inProgressColId = "";
  let reviewColId = "";
  let doneColId = "";
  let taskAId = "";
  let taskBId = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    scheduler = app.get(SummarySchedulerService);

    // 1. Register owner, viewer, outsider
    const ownerReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "Sprint Owner",
        email: ownerEmail,
        password: "strong-password-123",
        workspaceName: `Sprint WS ${tag}`,
      })
      .expect(201);
    ownerCookie = extractCookie(ownerReg);
    workspaceId = ownerReg.body.workspaces[0].id;

    const viewerReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "Sprint Viewer",
        email: viewerEmail,
        password: "strong-password-123",
      })
      .expect(201);
    viewerCookie = extractCookie(viewerReg);

    const outsiderReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "Sprint Outsider",
        email: outsiderEmail,
        password: "strong-password-123",
      })
      .expect(201);
    outsiderCookie = extractCookie(outsiderReg);

    // Invite viewer into owner's workspace
    const inviteRes = await request(app.getHttpServer())
      .post(`/workspaces/${workspaceId}/invitations`)
      .set("Cookie", ownerCookie)
      .send({ email: viewerEmail, role: "viewer" })
      .expect(201);

    await request(app.getHttpServer())
      .post("/invitations/accept")
      .set("Cookie", viewerCookie)
      .send({ token: inviteRes.body.token })
      .expect(200);

    // 2. Create a board with Backlog, Todo, In Progress, Review, Done columns
    const boardRes = await request(app.getHttpServer())
      .post(`/boards?workspaceId=${workspaceId}`)
      .set("Cookie", ownerCookie)
      .send({
        name: `Sprint Board ${tag}`,
        columns: [
          { name: "Backlog", category: "backlog" },
          { name: "Todo", category: "todo" },
          { name: "In Progress", category: "in_progress" },
          { name: "Review", category: "review" },
          { name: "Done", category: "done" },
        ],
      })
      .expect(201);

    boardId = boardRes.body.id;
    backlogColId = boardRes.body.columns[0].id;
    todoColId = boardRes.body.columns[1].id;
    inProgressColId = boardRes.body.columns[2].id;
    reviewColId = boardRes.body.columns[3].id;
    doneColId = boardRes.body.columns[4].id;

    // Seed two tasks: taskA in Backlog, taskB in Todo depending on taskA
    const tA = await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: backlogColId,
        title: "Prepare API schema",
        description: "Base schema for sprint",
        priority: "medium",
        expectedBoardRevision: 1,
      })
      .expect(201);
    taskAId = tA.body.createdTaskId;

    const tB = await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: todoColId,
        title: "Build sprint consumer",
        description: "Consumes schema",
        priority: "medium",
        expectedBoardRevision: tA.body.board.revision,
      })
      .expect(201);
    taskBId = tB.body.createdTaskId;

    await prisma.taskDependency.create({
      data: {
        boardId,
        taskId: taskBId,
        dependsOnTaskId: taskAId,
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { in: [ownerEmail, viewerEmail, outsiderEmail] } },
    });
    await prisma.workspace.deleteMany({
      where: { id: workspaceId },
    });
    await app.close();
  });

  it("generates a revisioned sprint proposal, validates per-item rejection, applies approved subset transactionally, and rejects stale/expired proposals", async () => {
    // RBAC: viewer cannot generate proposal (403); outsider gets 404
    await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals`)
      .set("Cookie", viewerCookie)
      .send({ goal: "Unauthorized sprint" })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals`)
      .set("Cookie", outsiderCookie)
      .send({ goal: "Cross-workspace sprint" })
      .expect(404);

    // Owner generates sprint proposal
    const createRes = await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals`)
      .set("Cookie", ownerCookie)
      .send({
        goal: "Ship UK filing timeline",
        scope: { maxNewTasks: 3, maxMoves: 2, includeDependencyLinks: true },
      })
      .expect(201);

    const proposal = createRes.body;
    expect(proposal.status).toBe("pending");
    expect(proposal.baseBoardRevision).toBeGreaterThanOrEqual(3);
    expect(proposal.validation.valid).toBe(true);
    expect(proposal.validation.cycles).toEqual([]);
    expect(proposal.validation.topologicalOrder.length).toBeGreaterThanOrEqual(5);
    expect(proposal.items.some((i: { kind: string }) => i.kind === "create_task")).toBe(true);
    expect(proposal.items.some((i: { kind: string }) => i.kind === "move_task")).toBe(true);
    expect(proposal.items.some((i: { kind: string }) => i.kind === "update_priority")).toBe(true);

    // Subset validation: rejecting draft-1 while keeping draft-2 fails validation
    const create1 = proposal.items.find(
      (i: { draftKey?: string }) => i.draftKey === "draft-1",
    );
    const create2 = proposal.items.find(
      (i: { draftKey?: string }) => i.draftKey === "draft-2",
    );
    const moveItem = proposal.items.find(
      (i: { kind: string }) => i.kind === "move_task",
    );
    const prioItem = proposal.items.find(
      (i: { kind: string }) => i.kind === "update_priority",
    );

    const invalidCheck = await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals/${proposal.id}/validate`)
      .set("Cookie", ownerCookie)
      .send({ approvedItemIds: [create2.itemId] })
      .expect(200);
    expect(invalidCheck.body.validation.valid).toBe(false);
    expect(invalidCheck.body.validation.errors.join(" ")).toMatch(/draft-1/i);

    // Attempting to apply that invalid subset returns 400 with zero partial mutations
    await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals/${proposal.id}/apply`)
      .set("Cookie", ownerCookie)
      .send({
        approvedItemIds: [create2.itemId],
        expectedBoardRevision: proposal.baseBoardRevision,
      })
      .expect(400);

    // Apply approved subset: create1 + create2 + moveItem + prioItem (rejecting draft-3!)
    const approvedIds = [
      create1.itemId,
      create2.itemId,
      moveItem.itemId,
      prioItem.itemId,
    ];
    const applyRes = await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals/${proposal.id}/apply`)
      .set("Cookie", ownerCookie)
      .send({
        approvedItemIds: approvedIds,
        expectedBoardRevision: proposal.baseBoardRevision,
      })
      .expect(200);

    expect(applyRes.body.proposal.status).toBe("applied");
    expect(applyRes.body.proposal.appliedItemIds).toEqual(approvedIds);
    expect(applyRes.body.createdTaskIds).toHaveLength(2);
    expect(applyRes.body.board.revision).toBe(proposal.baseBoardRevision + 1);

    // Verify taskA moved to Todo and priority raised to high, and draft-2 depends on draft-1
    const todoCol = applyRes.body.board.columns.find(
      (c: { id: string }) => c.id === todoColId,
    );
    const updatedTaskA = todoCol.tasks.find((t: { id: string }) => t.id === taskAId);
    expect(updatedTaskA).toBeTruthy();
    expect(updatedTaskA.priority).toBe("high");

    const createdSecond = todoCol.tasks.find(
      (t: { id: string }) => t.id === applyRes.body.createdTaskIds[1],
    );
    expect(createdSecond.dependsOnTaskIds).toContain(
      applyRes.body.createdTaskIds[0],
    );

    // Stale revision rejection test: generate proposal 2, mutate board, then try to apply -> 409
    const prop2Res = await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals`)
      .set("Cookie", ownerCookie)
      .send({ goal: "Stale check sprint", scope: { maxNewTasks: 1 } })
      .expect(201);
    const prop2 = prop2Res.body;

    // Concurrent edit bumps board revision
    await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: inProgressColId,
        title: "Concurrent task",
        description: "Bumps revision",
        expectedBoardRevision: prop2.baseBoardRevision,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals/${prop2.id}/apply`)
      .set("Cookie", ownerCookie)
      .send({
        approvedItemIds: prop2.items.map((i: { itemId: string }) => i.itemId),
        expectedBoardRevision: prop2.baseBoardRevision,
      })
      .expect(409);

    // Expired proposal rejection test
    const prop3Res = await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals`)
      .set("Cookie", ownerCookie)
      .send({ goal: "Expiry check sprint", scope: { maxNewTasks: 1 } })
      .expect(201);
    const prop3 = prop3Res.body;

    await prisma.sprintProposal.update({
      where: { id: prop3.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await request(app.getHttpServer())
      .post(`/boards/${boardId}/sprint-proposals/${prop3.id}/apply`)
      .set("Cookie", ownerCookie)
      .send({
        approvedItemIds: prop3.items.map((i: { itemId: string }) => i.itemId),
      })
      .expect(409);
  });

  it("computes deterministic SQL stand-up & weekly summaries with state durations, citations, and opt-in scheduled worker runs", async () => {
    // Move one task into Review and one into Done so every workflow category is represented
    const boardSnap = await request(app.getHttpServer())
      .get(`/boards/${boardId}`)
      .set("Cookie", ownerCookie)
      .expect(200);
    let rev = boardSnap.body.revision;

    const reviewTask = await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: reviewColId,
        title: "Verify filing checksum",
        description: "Awaiting human review",
        expectedBoardRevision: rev,
      })
      .expect(201);
    rev = reviewTask.body.board.revision;

    const doneTask = await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: doneColId,
        title: "Bootstrap Postgres cluster",
        description: "Completed setup",
        expectedBoardRevision: rev,
      })
      .expect(201);

    // Viewer can generate on-demand summaries (read-only analytics), cannot change schedules (403)
    const standupRes = await request(app.getHttpServer())
      .post(`/boards/${boardId}/summaries/generate`)
      .set("Cookie", viewerCookie)
      .send({ kind: "standup" })
      .expect(201);

    const summary = standupRes.body;
    expect(summary.kind).toBe("standup");
    expect(summary.trigger).toBe("on_demand");
    expect(summary.metrics.totalTasks).toBeGreaterThanOrEqual(7);
    expect(summary.metrics.completedInPeriod).toBeGreaterThanOrEqual(1);
    expect(summary.metrics.inReviewCount).toBe(1);
    expect(summary.metrics.inProgressCount).toBe(1);
    expect(summary.metrics.blockedCount).toBeGreaterThanOrEqual(1);
    expect(summary.metrics.stateDurations.length).toBeGreaterThanOrEqual(3);
    expect(summary.metrics.longestStalledTasks.length).toBeGreaterThanOrEqual(1);
    expect(
      summary.citations.every((c: { url: string }) => c.url.startsWith("#task-")),
    ).toBe(true);
    expect(summary.citations.some((c: { taskId: string }) => c.taskId === doneTask.body.createdTaskId)).toBe(true);

    await request(app.getHttpServer())
      .patch(`/boards/${boardId}/summaries/schedule`)
      .set("Cookie", viewerCookie)
      .send({ standupEnabled: true })
      .expect(403);

    // Owner enables opt-in scheduled stand-up + weekly worker
    const schedRes = await request(app.getHttpServer())
      .patch(`/boards/${boardId}/summaries/schedule`)
      .set("Cookie", ownerCookie)
      .send({
        standupEnabled: true,
        weeklyEnabled: true,
        standupHourUtc: 9,
        weeklyDayUtc: 1,
        weeklyHourUtc: 9,
      })
      .expect(200);
    expect(schedRes.body.standupEnabled).toBe(true);
    expect(schedRes.body.weeklyEnabled).toBe(true);

    // Run scheduler tick at Monday 10:00 UTC -> generates both scheduled standup + weekly summaries
    const monday10Utc = new Date("2026-12-28T10:00:00.000Z"); // Monday
    const firstTick = await scheduler.runTick(monday10Utc);
    expect(firstTick.generatedCount).toBe(2);

    // Immediate second tick 5 minutes later should NOT duplicate scheduled summaries
    const secondTick = await scheduler.runTick(
      new Date("2026-12-28T10:05:00.000Z"),
    );
    expect(secondTick.generatedCount).toBe(0);

    const listRes = await request(app.getHttpServer())
      .get(`/boards/${boardId}/summaries`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(
      listRes.body.summaries.some(
        (s: { trigger: string; kind: string }) =>
          s.trigger === "scheduled" && s.kind === "standup",
      ),
    ).toBe(true);
    expect(
      listRes.body.summaries.some(
        (s: { trigger: string; kind: string }) =>
          s.trigger === "scheduled" && s.kind === "weekly",
      ),
    ).toBe(true);
  });
});
