import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { AI_MODEL_PROVIDER } from "../src/ai/ai-provider.interface";
import { StubAiProvider } from "../src/ai/stub-ai.provider";
import { PrismaService } from "../src/prisma/prisma.service";
import type {
  AiRunsListResponse,
  BoardDto,
  BriefProposalResponse,
  CommitBriefBoardResponse,
  RefineTaskResponse,
} from "../../shared/contracts";

describe("Phase 3 AI task refinement and specification brief import", () => {
  const runId = crypto.randomUUID().slice(0, 8);
  const createdEmails: string[] = [];
  let app: INestApplication;
  let prisma: PrismaService;
  let stubProvider: StubAiProvider;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const provider = app.get(AI_MODEL_PROVIDER);
    if (!(provider instanceof StubAiProvider)) {
      throw new Error("Expected StubAiProvider during integration tests.");
    }
    stubProvider = provider;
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
    const email = `p3-${label}-${runId}@test.local`;
    createdEmails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/auth/register")
      .send({
        email,
        name: `P3 ${label}`,
        password: "strong-password-123",
        workspaceName: `P3 ${label} Workspace`,
      })
      .expect(201);
    return {
      email,
      agent,
      userId: res.body.user.id as string,
      workspaceId: res.body.workspaces[0].id as string,
    };
  }

  test("refines a task with structured diff, enforces RBAC, retries transient invalid JSON, and records AiRun", async () => {
    const owner = await registerAgent("owner");
    const viewer = await registerAgent("viewer");
    const outsider = await registerAgent("outsider");

    // Invite viewer into owner's workspace
    const inviteRes = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/invitations`)
      .send({ email: viewer.email, role: "viewer" })
      .expect(201);
    await viewer.agent
      .post("/invitations/accept")
      .send({ token: inviteRes.body.token })
      .expect(200);

    // Create a board and task
    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Refinement Board",
        columns: [
          { name: "Todo", category: "todo" },
          { name: "Done", category: "done" },
        ],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;

    const taskRes = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: board.columns[0].id,
        title: "Handle company search leading zeros",
        description: "Keep leading zeros intact.",
        subtasks: [{ title: "Add input parser", isCompleted: false }],
        expectedBoardRevision: board.revision,
      })
      .expect(201);
    const taskId = taskRes.body.createdTaskId as string;

    // Viewer cannot refine (403); outsider gets 404
    await viewer.agent.post(`/tasks/${taskId}/refine`).send({}).expect(403);
    await outsider.agent.post(`/tasks/${taskId}/refine`).send({}).expect(404);

    // Script a transient invalid JSON fault on attempt 1 -> retry succeeds on attempt 2
    stubProvider.setScriptedFaults(["invalid_json"]);
    const refineRes = await owner.agent
      .post(`/tasks/${taskId}/refine`)
      .send({ instruction: "Include edge cases for alphabetic prefixes" })
      .expect(200);

    const refined = refineRes.body as RefineTaskResponse;
    expect(refined.taskId).toBe(taskId);
    expect(refined.usage.attempts).toBe(2);
    expect(refined.proposal.description).toContain("alphabetic prefixes");
    expect(refined.proposal.subtasks.length).toBeGreaterThan(0);
    expect(refined.proposal.acceptanceCriteria.length).toBeGreaterThan(0);

    // Refinement must not mutate the task until the user accepts selected fields
    const beforeApply = (
      await owner.agent.get(`/boards/${board.id}`).expect(200)
    ).body as BoardDto;
    const unedited = beforeApply.columns[0].tasks[0];
    expect(unedited.description).toBe("Keep leading zeros intact.");
    expect(unedited.acceptanceCriteria).toEqual([]);

    // Apply only description + first acceptance criterion via PATCH /tasks/:id
    const updatedRes = await owner.agent
      .patch(`/tasks/${taskId}`)
      .send({
        description: refined.proposal.description,
        acceptanceCriteria: [refined.proposal.acceptanceCriteria[0]],
        expectedBoardRevision: beforeApply.revision,
      })
      .expect(200);
    const updatedBoard = updatedRes.body as BoardDto;
    expect(updatedBoard.columns[0].tasks[0].description).toBe(
      refined.proposal.description,
    );
    expect(updatedBoard.columns[0].tasks[0].acceptanceCriteria).toEqual([
      refined.proposal.acceptanceCriteria[0],
    ]);

    // Timeout exhaustion returns 504 and records a failed AiRun
    stubProvider.setScriptedFaults(["timeout", "timeout", "timeout"]);
    await owner.agent.post(`/tasks/${taskId}/refine`).send({}).expect(504);

    const runsRes = await owner.agent
      .get(`/workspaces/${owner.workspaceId}/ai/runs`)
      .expect(200);
    const runs = (runsRes.body as AiRunsListResponse).runs;
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs.some((r) => r.status === "succeeded" && r.operation === "refine_task")).toBe(true);
    expect(runs.some((r) => r.status === "failed" && r.operation === "refine_task")).toBe(true);
  });

  test("imports fixtures/companylens-brief.md with 100% section coverage, rejects broken/cyclic dependencies, and commits idempotently", async () => {
    const owner = await registerAgent("brief-owner");
    const briefPath = path.resolve(
      process.cwd(),
      "..",
      "fixtures",
      "companylens-brief.md",
    );
    const markdown = fs.readFileSync(briefPath, "utf8");

    // Oversized brief rejected (400)
    await owner.agent
      .post("/ai/brief/propose")
      .send({
        workspaceId: owner.workspaceId,
        markdown: "x".repeat(50_001),
      })
      .expect(400);

    // Propose from CompanyLens fixture
    const proposeRes = await owner.agent
      .post("/ai/brief/propose")
      .send({
        workspaceId: owner.workspaceId,
        markdown,
      })
      .expect(200);

    const proposal = proposeRes.body as BriefProposalResponse;
    expect(proposal.boardName).toBe("CompanyLens");
    expect(proposal.sections.map((s) => s.sourceId)).toEqual([
      "sec-1-company-identity",
      "sec-2-company-profile",
      "sec-3-filing-timeline",
      "sec-4-architecture-decision",
    ]);
    expect(proposal.validation.valid).toBe(true);
    expect(proposal.coverage.coverageRatio).toBe(1);
    expect(proposal.coverage.inferredTaskCount).toBe(0);
    expect(proposal.tasks).toHaveLength(4);

    // Filing timeline task ("After profile lookup works...") depends on Company profile task
    const profileTask = proposal.tasks.find((t) =>
      t.sourceIds.includes("sec-2-company-profile"),
    )!;
    const timelineTask = proposal.tasks.find((t) =>
      t.sourceIds.includes("sec-3-filing-timeline"),
    )!;
    expect(timelineTask.dependsOn).toContain(profileTask.draftId);

    // Removing prerequisite card fails both /ai/brief/validate and /ai/brief/commit
    const brokenTasks = proposal.tasks.filter(
      (t) => t.draftId !== profileTask.draftId,
    );
    const validateRes = await owner.agent
      .post("/ai/brief/validate")
      .send({ sections: proposal.sections, tasks: brokenTasks })
      .expect(200);
    expect(validateRes.body.validation.valid).toBe(false);
    expect(validateRes.body.validation.issues[0].code).toBe(
      "unknown_dependency",
    );

    const brokenCommitRes = await owner.agent
      .post("/ai/brief/commit")
      .send({
        workspaceId: owner.workspaceId,
        idempotencyKey: `broken-${runId}`,
        boardName: proposal.boardName,
        columns: proposal.columns,
        sections: proposal.sections,
        tasks: brokenTasks,
      })
      .expect(400);
    expect(brokenCommitRes.body.issues[0].code).toBe("unknown_dependency");

    // Dependency cycle rejected by /ai/brief/commit
    const cyclicTasks = proposal.tasks.map((task) =>
      task.draftId === profileTask.draftId
        ? { ...task, dependsOn: [timelineTask.draftId] }
        : task,
    );
    const cycleCommitRes = await owner.agent
      .post("/ai/brief/commit")
      .send({
        workspaceId: owner.workspaceId,
        idempotencyKey: `cycle-${runId}`,
        boardName: proposal.boardName,
        columns: proposal.columns,
        sections: proposal.sections,
        tasks: cyclicTasks,
      })
      .expect(400);
    expect(
      cycleCommitRes.body.issues.some(
        (i: { code: string }) => i.code === "dependency_cycle",
      ),
    ).toBe(true);

    // Valid commit persists board, tasks, acceptanceCriteria, and TaskDependency rows
    const idempotencyKey = `companylens-${runId}`;
    const commitRes = await owner.agent
      .post("/ai/brief/commit")
      .send({
        workspaceId: owner.workspaceId,
        idempotencyKey,
        boardName: proposal.boardName,
        columns: proposal.columns,
        sections: proposal.sections,
        tasks: proposal.tasks,
      })
      .expect(201);

    const committed = commitRes.body as CommitBriefBoardResponse;
    expect(committed.duplicate).toBe(false);
    expect(committed.createdTaskCount).toBe(4);
    expect(committed.dependencyCount).toBeGreaterThanOrEqual(1);

    const allTasks = committed.board.columns.flatMap((c) => c.tasks);
    expect(allTasks).toHaveLength(4);
    const savedTimeline = allTasks.find((t) =>
      t.title.toLowerCase().includes("filing timeline"),
    )!;
    const savedProfile = allTasks.find((t) =>
      t.title.toLowerCase().includes("company profile"),
    )!;
    expect(savedTimeline.dependsOnTaskIds).toContain(savedProfile.id);
    expect(savedTimeline.acceptanceCriteria.length).toBeGreaterThan(0);

    // Repeating commit with same idempotencyKey does not duplicate the board
    const repeatRes = await owner.agent
      .post("/ai/brief/commit")
      .send({
        workspaceId: owner.workspaceId,
        idempotencyKey,
        boardName: proposal.boardName,
        columns: proposal.columns,
        sections: proposal.sections,
        tasks: proposal.tasks,
      })
      .expect(201);
    expect(repeatRes.body.duplicate).toBe(true);
    expect(repeatRes.body.board.id).toBe(committed.board.id);

    // Verify AiRun recorded brief coverage telemetry
    const runsRes = await owner.agent
      .get(`/workspaces/${owner.workspaceId}/ai/runs`)
      .expect(200);
    const briefRun = (runsRes.body as AiRunsListResponse).runs.find(
      (r) => r.operation === "brief_proposal",
    );
    expect(briefRun).toBeDefined();
    expect(briefRun?.metrics.coverageRatio).toBe(1);
    expect(briefRun?.metrics.inferredTaskCount).toBe(0);
  });

  test("enforces per-user hourly AI usage cap with 429 Too Many Requests", async () => {
    const cappedUser = await registerAgent("capped");
    const prevCap = process.env.AI_MAX_RUNS_PER_USER_PER_HOUR;
    process.env.AI_MAX_RUNS_PER_USER_PER_HOUR = "1";
    try {
      const sampleBrief = "# Tiny\n\n## Core\nBuild one feature cleanly.";
      await cappedUser.agent
        .post("/ai/brief/propose")
        .send({ workspaceId: cappedUser.workspaceId, markdown: sampleBrief })
        .expect(200);

      await cappedUser.agent
        .post("/ai/brief/propose")
        .send({ workspaceId: cappedUser.workspaceId, markdown: sampleBrief })
        .expect(429);
    } finally {
      if (prevCap === undefined) {
        delete process.env.AI_MAX_RUNS_PER_USER_PER_HOUR;
      } else {
        process.env.AI_MAX_RUNS_PER_USER_PER_HOUR = prevCap;
      }
    }
  });
});
