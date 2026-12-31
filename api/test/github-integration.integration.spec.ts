import "reflect-metadata";
import { createHmac } from "node:crypto";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { parseApiPort } from "../src/common/port.util";
import { createRawBodyJsonMiddleware } from "../src/common/raw-body.middleware";
import { PrismaService } from "../src/prisma/prisma.service";

function extractCookie(res: request.Response): string {
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const session = list.find((c) => c.startsWith("kanban_session="));
  if (!session) throw new Error("Missing kanban_session cookie");
  return session.split(";")[0];
}

function signPayload(rawBody: string, secret: string): string {
  return (
    "sha256=" +
    createHmac("sha256", secret).update(Buffer.from(rawBody, "utf8")).digest("hex")
  );
}

describe("Phase 9 — GitHub App Integration (PostgreSQL integration)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const tag = `p9-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const ownerEmail = `${tag}-owner@test.local`;
  const viewerEmail = `${tag}-viewer@test.local`;
  const outsiderEmail = `${tag}-outsider@test.local`;

  let ownerCookie = "";
  let viewerCookie = "";
  let outsiderCookie = "";
  let workspaceId = "";
  let boardId = "";
  let secondBoardId = "";
  let todoColId = "";
  let reviewColId = "";
  let doneColId = "";
  let taskId = "";
  let taskKey = "";
  let webhookSecret = "";

  const repositoryId = `99${Date.now().toString().slice(-7)}`;
  const installationId = `77${Date.now().toString().slice(-5)}`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication(undefined, { bodyParser: false });
    app.use(createRawBodyJsonMiddleware());
    await app.init();
    prisma = app.get(PrismaService);

    // 1. Register owner, viewer, outsider
    const ownerReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "GitHub Owner",
        email: ownerEmail,
        password: "strong-password-123",
        workspaceName: `GitHub WS ${tag}`,
      })
      .expect(201);
    ownerCookie = extractCookie(ownerReg);
    workspaceId = ownerReg.body.workspaces[0].id;

    const viewerReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "GitHub Viewer",
        email: viewerEmail,
        password: "strong-password-123",
      })
      .expect(201);
    viewerCookie = extractCookie(viewerReg);

    const outsiderReg = await request(app.getHttpServer())
      .post("/auth/register")
      .send({
        name: "GitHub Outsider",
        email: outsiderEmail,
        password: "strong-password-123",
      })
      .expect(201);
    outsiderCookie = extractCookie(outsiderReg);

    // Invite viewer into owner's workspace with VIEWER role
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

    // Create main board with Todo, In Progress, Review, Done columns
    const boardRes = await request(app.getHttpServer())
      .post(`/boards?workspaceId=${workspaceId}`)
      .set("Cookie", ownerCookie)
      .send({
        name: `GitHub Board ${tag}`,
        columns: [
          { name: "Todo", category: "todo" },
          { name: "In Progress", category: "in_progress" },
          { name: "Review", category: "review" },
          { name: "Done", category: "done" },
        ],
      })
      .expect(201);

    boardId = boardRes.body.id;
    todoColId = boardRes.body.columns[0].id;
    reviewColId = boardRes.body.columns[2].id;
    doneColId = boardRes.body.columns[3].id;

    // Create second board to test one-repo-per-board conflict
    const secondBoardRes = await request(app.getHttpServer())
      .post(`/boards?workspaceId=${workspaceId}`)
      .set("Cookie", ownerCookie)
      .send({
        name: `Second Board ${tag}`,
        columns: [{ name: "Todo", category: "todo" }],
      })
      .expect(201);
    secondBoardId = secondBoardRes.body.id;

    // Create a task with explicit acceptance criteria in Todo
    const taskRes = await request(app.getHttpServer())
      .post(`/boards/${boardId}/tasks`)
      .set("Cookie", ownerCookie)
      .send({
        columnId: todoColId,
        title: "Implement HMAC webhook verification",
        description: "Verify GitHub webhook signatures using raw request body.",
        acceptanceCriteria: [
          "Verify raw-body HMAC signature using timingSafeEqual",
          "Add unit test coverage for rejected signatures",
        ],
      })
      .expect(201);

    taskId = taskRes.body.createdTaskId;
    const createdTask = taskRes.body.board.columns[0].tasks.find(
      (t: { id: string }) => t.id === taskId,
    );
    taskKey = createdTask.key;
    expect(taskKey).toMatch(/^[A-Z0-9]+-1$/);
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: [ownerEmail, viewerEmail, outsiderEmail] } },
      select: { id: true },
    });
    const userIds = users.map((u) => u.id);

    const memberships = await prisma.membership.findMany({
      where: { userId: { in: userIds } },
      select: { workspaceId: true },
    });
    const workspaceIds = Array.from(
      new Set([workspaceId, ...memberships.map((m) => m.workspaceId)]),
    ).filter(Boolean);

    if (workspaceIds.length > 0) {
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app.close();
  });

  it("enforces RBAC on GitHub integration settings and one-repo-per-board uniqueness", async () => {
    // Viewer cannot link a repo (403)
    await request(app.getHttpServer())
      .put(`/boards/${boardId}/github`)
      .set("Cookie", viewerCookie)
      .send({
        installationId,
        repositoryId,
        owner: "acme",
        repo: "kanban-app",
        autoMoveToReview: true,
        summarizeDiffs: true,
      })
      .expect(403);

    // Outsider gets 404 resource isolation
    await request(app.getHttpServer())
      .get(`/boards/${boardId}/github`)
      .set("Cookie", outsiderCookie)
      .expect(404);

    // Owner links repository to main board -> receives one-time webhookSecret
    const linkRes = await request(app.getHttpServer())
      .put(`/boards/${boardId}/github`)
      .set("Cookie", ownerCookie)
      .send({
        installationId,
        repositoryId,
        owner: "acme",
        repo: "kanban-app",
        autoMoveToReview: true,
        summarizeDiffs: true,
      })
      .expect(200);

    expect(linkRes.body.link.fullName).toBe("acme/kanban-app");
    expect(linkRes.body.link.repositoryId).toBe(repositoryId);
    expect(linkRes.body.link.installationId).toBe(installationId);
    expect(linkRes.body.webhookPath).toBe("/webhooks/github");
    expect(typeof linkRes.body.webhookSecret).toBe("string");
    webhookSecret = linkRes.body.webhookSecret;

    // Linking the same repositoryId to a second board is blocked with 409 Conflict
    await request(app.getHttpServer())
      .put(`/boards/${secondBoardId}/github`)
      .set("Cookie", ownerCookie)
      .send({
        installationId,
        repositoryId,
        owner: "acme",
        repo: "kanban-app",
        autoMoveToReview: true,
        summarizeDiffs: true,
      })
      .expect(409);

    // Viewer CAN read integration status without seeing the raw webhook secret
    const viewerGet = await request(app.getHttpServer())
      .get(`/boards/${boardId}/github`)
      .set("Cookie", viewerCookie)
      .expect(200);
    expect(viewerGet.body.link.fullName).toBe("acme/kanban-app");
    expect(viewerGet.body.link.webhookSecret).toBeUndefined();
  });

  it("rejects missing/tampered raw-body HMAC signatures, unmapped repos, and mismatched installation IDs", async () => {
    const payload = {
      action: "opened",
      installation: { id: Number(installationId) },
      repository: { id: Number(repositoryId), full_name: "acme/kanban-app" },
      pull_request: {
        number: 10,
        title: `${taskKey}: Bad signature test`,
        state: "open",
        draft: false,
        html_url: "https://github.com/acme/kanban-app/pull/10",
        head: { sha: "0000000000000000000000000000000000000001", ref: "feat/gh-1" },
      },
    };
    const raw = JSON.stringify(payload);

    // 1. Missing signature -> 401
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-missing-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .send(raw)
      .expect(401);

    // 2. Tampered signature -> 401
    const wrongSig = signPayload(raw, "wrong-secret-value-123456");
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-bad-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", wrongSig)
      .send(raw)
      .expect(401);

    // 3. Unmapped repository -> 404
    const unmappedRaw = JSON.stringify({
      ...payload,
      repository: { id: 123456789999, full_name: "other/repo" },
    });
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-unmapped-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", signPayload(unmappedRaw, webhookSecret))
      .send(unmappedRaw)
      .expect(404);

    // 4. Installation mismatch -> 403
    const badInstallRaw = JSON.stringify({
      ...payload,
      installation: { id: 99999999 },
    });
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-install-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", signPayload(badInstallRaw, webhookSecret))
      .send(badInstallRaw)
      .expect(403);
  });

  it("links ready PR, auto-moves task to Review, deduplicates delivery replays, processes async diff job with commit SHA & omitted-file disclosure, and keeps Done human-controlled on PR merge", async () => {
    const commitSha = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    const prDeliveryId = `deliv-pr-open-${tag}`;
    const prPayload = {
      action: "opened",
      installation: { id: Number(installationId) },
      repository: { id: Number(repositoryId), full_name: "acme/kanban-app" },
      pull_request: {
        id: 501,
        number: 42,
        title: `feat: ${taskKey} verify raw-body HMAC signatures`,
        body: "Implements signature checks and unit tests.",
        state: "open",
        draft: false,
        merged: false,
        html_url: "https://github.com/acme/kanban-app/pull/42",
        user: { login: "octocat" },
        head: { sha: commitSha, ref: `feat/${taskKey.toLowerCase()}-hmac` },
        files: [
          {
            filename: "api/src/github/verify.ts",
            additions: 34,
            deletions: 2,
            patch:
              "+ export function verifyHmac(rawBody: Buffer) { return timingSafeEqual(a, b); }",
          },
          {
            filename: "api/test/verify.spec.ts",
            additions: 22,
            deletions: 0,
            patch:
              "+ it('rejects invalid signatures', () => expect(verifyHmac(buf)).toBe(false));",
          },
          {
            filename: "package-lock.json",
            additions: 500,
            deletions: 200,
            patch: "+ lockfile churn",
          },
        ],
      },
    };

    const prRaw = JSON.stringify(prPayload);
    const prSig = signPayload(prRaw, webhookSecret);

    // 1. Deliver valid signed pull_request webhook
    const firstRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", prDeliveryId)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", prSig)
      .send(prRaw)
      .expect(200);

    expect(firstRes.body.status).toBe("processed");
    expect(firstRes.body.linkedTaskKeys).toContain(taskKey);
    expect(firstRes.body.movedToReviewTaskIds).toContain(taskId);
    expect(firstRes.body.queuedDiffJobIds.length).toBe(1);

    // 2. Replay exact same delivery ID -> deduplicated cleanly without duplicate work
    const replayRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", prDeliveryId)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", prSig)
      .send(prRaw)
      .expect(200);

    expect(replayRes.body.status).toBe("duplicate");

    // 3. Confirm task moved automatically into Review column
    const boardAfterPr = await request(app.getHttpServer())
      .get(`/boards/${boardId}`)
      .set("Cookie", ownerCookie)
      .expect(200);
    const reviewCol = boardAfterPr.body.columns.find(
      (c: { id: string }) => c.id === reviewColId,
    );
    expect(
      reviewCol.tasks.some((t: { id: string }) => t.id === taskId),
    ).toBe(true);

    // 4. Ensure async diff job completes (trigger drain if still queued) & verify commit SHA + omitted-file disclosure
    await request(app.getHttpServer())
      .post(`/boards/${boardId}/github/jobs/process`)
      .set("Cookie", ownerCookie)
      .expect(200);

    // Wait briefly for any in-flight setImmediate job to finalize
    let taskGithub = await request(app.getHttpServer())
      .get(`/tasks/${taskId}/github`)
      .set("Cookie", ownerCookie)
      .expect(200);
    for (let i = 0; i < 15 && taskGithub.body.diffJobs[0]?.status !== "completed"; i++) {
      await new Promise((r) => setTimeout(r, 80));
      taskGithub = await request(app.getHttpServer())
        .get(`/tasks/${taskId}/github`)
        .set("Cookie", ownerCookie)
        .expect(200);
    }

    expect(taskGithub.body.links).toHaveLength(1);
    expect(taskGithub.body.links[0].kind).toBe("pull_request");
    expect(taskGithub.body.links[0].number).toBe(42);
    expect(taskGithub.body.links[0].headSha).toBe(commitSha);

    expect(taskGithub.body.diffJobs).toHaveLength(1);
    const diffJob = taskGithub.body.diffJobs[0];
    expect(diffJob.status).toBe("completed");
    expect(diffJob.commitSha).toBe(commitSha);
    expect(diffJob.summary).toContain(commitSha.slice(0, 12));
    expect(diffJob.omittedFiles).toEqual(["package-lock.json"]);
    expect(diffJob.omissionReason).toContain("lockfile");
    expect(diffJob.criteriaChecklist).toHaveLength(2);
    expect(diffJob.criteriaChecklist[0].status).toBe("addressed");

    // 5. Link a push commit and a check_run to the same task
    const pushRaw = JSON.stringify({
      ref: `refs/heads/feat/${taskKey.toLowerCase()}-hmac`,
      installation: { id: Number(installationId) },
      repository: { id: Number(repositoryId), full_name: "acme/kanban-app" },
      commits: [
        {
          id: "deadbeef1234567890abcdef1234567890abcdef",
          message: `test(${taskKey}): add edge case assertions`,
          url: "https://github.com/acme/kanban-app/commit/deadbeef",
          author: { username: "octocat" },
        },
      ],
    });
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-push-${tag}`)
      .set("X-GitHub-Event", "push")
      .set("X-Hub-Signature-256", signPayload(pushRaw, webhookSecret))
      .send(pushRaw)
      .expect(200);

    const checkRaw = JSON.stringify({
      action: "completed",
      installation: { id: Number(installationId) },
      repository: { id: Number(repositoryId), full_name: "acme/kanban-app" },
      check_run: {
        id: 8801,
        name: `CI Tests (${taskKey})`,
        status: "completed",
        conclusion: "success",
        head_sha: commitSha,
        html_url: "https://github.com/acme/kanban-app/runs/8801",
        check_suite: { head_branch: `feat/${taskKey.toLowerCase()}-hmac` },
      },
    });
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-check-${tag}`)
      .set("X-GitHub-Event", "check_run")
      .set("X-Hub-Signature-256", signPayload(checkRaw, webhookSecret))
      .send(checkRaw)
      .expect(200);

    const afterPushAndCheck = await request(app.getHttpServer())
      .get(`/tasks/${taskId}/github`)
      .set("Cookie", ownerCookie)
      .expect(200);
    const kinds = afterPushAndCheck.body.links.map(
      (l: { kind: string }) => l.kind,
    );
    expect(kinds).toContain("pull_request");
    expect(kinds).toContain("commit");
    expect(kinds).toContain("check_run");

    // 6. Deliver PR merged webhook -> MUST NOT move task to Done (human-controlled boundary!)
    const mergeRaw = JSON.stringify({
      action: "closed",
      installation: { id: Number(installationId) },
      repository: { id: Number(repositoryId), full_name: "acme/kanban-app" },
      pull_request: {
        id: 501,
        number: 42,
        title: `feat: ${taskKey} verify raw-body HMAC signatures`,
        state: "closed",
        draft: false,
        merged: true,
        html_url: "https://github.com/acme/kanban-app/pull/42",
        user: { login: "octocat" },
        head: { sha: commitSha, ref: `feat/${taskKey.toLowerCase()}-hmac` },
      },
    });
    const mergeRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-pr-merge-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", signPayload(mergeRaw, webhookSecret))
      .send(mergeRaw)
      .expect(200);

    expect(mergeRes.body.status).toBe("processed");

    // Task must remain in Review, NOT Done
    const boardAfterMerge = await request(app.getHttpServer())
      .get(`/boards/${boardId}`)
      .set("Cookie", ownerCookie)
      .expect(200);
    const doneCol = boardAfterMerge.body.columns.find(
      (c: { id: string }) => c.id === doneColId,
    );
    const reviewColAfterMerge = boardAfterMerge.body.columns.find(
      (c: { id: string }) => c.id === reviewColId,
    );
    expect(doneCol.tasks.some((t: { id: string }) => t.id === taskId)).toBe(
      false,
    );
    expect(
      reviewColAfterMerge.tasks.some((t: { id: string }) => t.id === taskId),
    ).toBe(true);

    // Audit comment noting human review required before Done should exist
    const commentsRes = await request(app.getHttpServer())
      .get(`/tasks/${taskId}/comments`)
      .set("Cookie", ownerCookie)
      .expect(200);
    expect(
      commentsRes.body.some((c: { body: string }) =>
        /human/i.test(c.body) && /done/i.test(c.body),
      ),
    ).toBe(true);

    // Bug 7 regression check: recorded deliveries store workspaceId FK cleanly
    const deliveryRow = await prisma.gitHubWebhookDelivery.findUnique({
      where: { deliveryId: prDeliveryId },
    });
    expect(deliveryRow?.workspaceId).toBe(workspaceId);
    expect(deliveryRow?.boardId).toBe(boardId);
  });

  it("validates API_PORT range strictly (Bug 2) and blocks self-dependencies at PostgreSQL level (Bug 8)", async () => {
    expect(parseApiPort(undefined)).toBe(4000);
    expect(parseApiPort("4001")).toBe(4001);
    expect(parseApiPort("65535")).toBe(65535);
    expect(() => parseApiPort("0")).toThrow(/Invalid API_PORT/);
    expect(() => parseApiPort("-1")).toThrow(/Invalid API_PORT/);
    expect(() => parseApiPort("999999")).toThrow(/Invalid API_PORT/);
    expect(() => parseApiPort("not-a-port")).toThrow(/Invalid API_PORT/);
    expect(() => parseApiPort("3000.5")).toThrow(/Invalid API_PORT/);

    await expect(
      prisma.taskDependency.create({
        data: {
          boardId,
          taskId,
          dependsOnTaskId: taskId,
        },
      }),
    ).rejects.toThrow(/TaskDependency_no_self_dependency_check|check constraint/i);
  });
});
