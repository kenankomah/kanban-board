import "dotenv/config";
import "reflect-metadata";
import crypto, { createHmac } from "node:crypto";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../src/app.module";
import { createRawBodyJsonMiddleware } from "../src/common/raw-body.middleware";
import { GitHubService } from "../src/github/github.service";
import { PrismaService } from "../src/prisma/prisma.service";
import type { BoardDto } from "../../shared/contracts";

function signPayload(rawBody: string, secret: string): string {
  return (
    "sha256=" +
    createHmac("sha256", secret)
      .update(Buffer.from(rawBody, "utf8"))
      .digest("hex")
  );
}

describe("Workspace-wide unique board prefixes (PostgreSQL integration)", () => {
  const tag = crypto.randomUUID().slice(0, 8);
  const email = `prefix-test-${tag}@test.local`;
  let app: INestApplication;
  let prisma: PrismaService;
  let agent: ReturnType<typeof request.agent>;
  let workspaceId = "";
  let secondWorkspaceId = "";

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication(undefined, { bodyParser: false });
    app.use(createRawBodyJsonMiddleware());
    await app.init();
    prisma = app.get(PrismaService);

    agent = request.agent(app.getHttpServer());
    const reg = await agent
      .post("/auth/register")
      .send({
        email,
        name: "Prefix Tester",
        password: "prefix-password-123",
        workspaceName: `Prefix WS 1 ${tag}`,
      })
      .expect(201);
    workspaceId = reg.body.workspaces[0].id as string;

    const ws2 = await agent
      .post("/workspaces")
      .send({ name: `Prefix WS 2 ${tag}` })
      .expect(201);
    secondWorkspaceId = ws2.body.id as string;
  });

  afterAll(async () => {
    if (prisma) {
      if (workspaceId) {
        await prisma.workspace.deleteMany({ where: { id: workspaceId } });
      }
      if (secondWorkspaceId) {
        await prisma.workspace.deleteMany({ where: { id: secondWorkspaceId } });
      }
      await prisma.user.deleteMany({ where: { email } });
    }
    if (app) {
      await app.close();
    }
  });

  it("auto-resolves colliding prefixes across boards (PL -> PL2 -> PL3) while isolating separate workspaces", async () => {
    const platform = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Platform Launch",
          columns: [{ name: "Todo" }, { name: "Review" }, { name: "Done" }],
        })
        .expect(201)
    ).body as BoardDto;

    const product = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Product Launch",
          columns: [{ name: "Todo" }, { name: "Review" }, { name: "Done" }],
        })
        .expect(201)
    ).body as BoardDto;

    const payment = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Payment Logic",
          columns: [{ name: "Todo" }],
        })
        .expect(201)
    ).body as BoardDto;

    expect(platform.keyPrefix).toBe("PL");
    expect(product.keyPrefix).toBe("PL2");
    expect(payment.keyPrefix).toBe("PL3");

    const t1 = await agent
      .post(`/boards/${platform.id}/tasks`)
      .send({
        columnId: platform.columns[0].id,
        title: "Build authentication",
        expectedBoardRevision: platform.revision,
      })
      .expect(201);
    expect((t1.body.board as BoardDto).columns[0].tasks[0].key).toBe("PL-1");

    const t2 = await agent
      .post(`/boards/${product.id}/tasks`)
      .send({
        columnId: product.columns[0].id,
        title: "Create marketing campaign",
        expectedBoardRevision: product.revision,
      })
      .expect(201);
    expect((t2.body.board as BoardDto).columns[0].tasks[0].key).toBe("PL2-1");

    const t3 = await agent
      .post(`/boards/${payment.id}/tasks`)
      .send({
        columnId: payment.columns[0].id,
        title: "Integrate Stripe",
        expectedBoardRevision: payment.revision,
      })
      .expect(201);
    expect((t3.body.board as BoardDto).columns[0].tasks[0].key).toBe("PL3-1");

    // Separate workspace can independently use PL without colliding
    const otherWsBoard = (
      await agent
        .post("/boards")
        .send({
          workspaceId: secondWorkspaceId,
          name: "Platform Launch",
          columns: [{ name: "Todo" }],
        })
        .expect(201)
    ).body as BoardDto;
    expect(otherWsBoard.keyPrefix).toBe("PL");
  });

  it("allows custom prefixes during board creation and rejects duplicates or invalid formats", async () => {
    const custom = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Billing Engine",
          keyPrefix: "  pay ",
          columns: [{ name: "Todo" }],
        })
        .expect(201)
    ).body as BoardDto;

    expect(custom.keyPrefix).toBe("PAY");

    const taskRes = await agent
      .post(`/boards/${custom.id}/tasks`)
      .send({
        columnId: custom.columns[0].id,
        title: "Add invoice export",
        expectedBoardRevision: custom.revision,
      })
      .expect(201);
    expect((taskRes.body.board as BoardDto).columns[0].tasks[0].key).toBe(
      "PAY-1",
    );

    // Duplicate custom prefix in the same workspace (case-insensitive) -> 409 Conflict
    const dupRes = await agent
      .post("/boards")
      .send({
        workspaceId,
        name: "Another Billing Board",
        keyPrefix: "pay",
        columns: [{ name: "Todo" }],
      })
      .expect(409);
    expect(dupRes.body.message).toContain("PAY");

    // Invalid custom prefix formats -> 400 Bad Request
    for (const badPrefix of ["", "PAY-1", "A B", "ABCDEFGHIJKLM"]) {
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Invalid Prefix Board",
          keyPrefix: badPrefix,
          columns: [{ name: "Todo" }],
        })
        .expect(400);
    }
  });

  it("preserves existing board prefix and task keys when renaming a board", async () => {
    const created = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Search Index",
          columns: [{ name: "Todo" }, { name: "Done" }],
        })
        .expect(201)
    ).body as BoardDto;
    expect(created.keyPrefix).toBe("SI");

    const task1Res = await agent
      .post(`/boards/${created.id}/tasks`)
      .send({
        columnId: created.columns[0].id,
        title: "Build tokenizer",
        expectedBoardRevision: created.revision,
      })
      .expect(201);
    const boardWithTask1 = task1Res.body.board as BoardDto;
    expect(boardWithTask1.columns[0].tasks[0].key).toBe("SI-1");

    // Rename board completely -> keyPrefix and existing task keys MUST remain unchanged
    const renamed = (
      await agent
        .patch(`/boards/${created.id}`)
        .send({
          name: "Discovery Engine",
          expectedBoardRevision: boardWithTask1.revision,
          columns: boardWithTask1.columns.map((c) => ({
            id: c.id,
            name: c.name,
          })),
        })
        .expect(200)
    ).body as BoardDto;

    expect(renamed.name).toBe("Discovery Engine");
    expect(renamed.keyPrefix).toBe("SI");
    expect(renamed.columns[0].tasks[0].key).toBe("SI-1");

    // Next task created on the renamed board continues using SI
    const task2Res = await agent
      .post(`/boards/${created.id}/tasks`)
      .send({
        columnId: renamed.columns[0].id,
        title: "Add ranking weights",
        expectedBoardRevision: renamed.revision,
      })
      .expect(201);
    const keys = (task2Res.body.board as BoardDto).columns[0].tasks.map(
      (t) => t.key,
    );
    expect(keys).toEqual(["SI-1", "SI-2"]);
  });

  it("auto-resolves prefixes on board imports and brief commits, and supports custom brief prefix", async () => {
    const importRes = await agent
      .post("/boards/import")
      .send({
        workspaceId,
        idempotencyKey: `imp-prefix-${tag}`,
        boards: [
          {
            name: "Analytics Pipeline",
            columns: [
              {
                name: "Todo",
                tasks: [{ title: "Ingest events", description: "", subtasks: [] }],
              },
            ],
          },
          {
            name: "Audit Portal",
            columns: [
              {
                name: "Todo",
                tasks: [{ title: "Export logs", description: "", subtasks: [] }],
              },
            ],
          },
        ],
      })
      .expect(201);

    const importedBoards = importRes.body.boards as BoardDto[];
    expect(importedBoards.map((b) => b.keyPrefix)).toEqual(["AP", "AP2"]);
    expect(importedBoards[0].columns[0].tasks[0].key).toBe("AP-1");
    expect(importedBoards[1].columns[0].tasks[0].key).toBe("AP2-1");

    // Commit brief with auto-resolved collision against existing AP/AP2 -> AP3
    const briefAuto = await agent
      .post("/ai/brief/commit")
      .send({
        workspaceId,
        idempotencyKey: `brief-auto-${tag}`,
        boardName: "Asset Platform",
        columns: [{ name: "Todo", category: "todo" }],
        sections: [],
        tasks: [
          {
            draftId: "d1",
            title: "Upload pipeline",
            description: "",
            columnCategory: "todo",
          },
        ],
      })
      .expect(201);
    expect((briefAuto.body.board as BoardDto).keyPrefix).toBe("AP3");
    expect((briefAuto.body.board as BoardDto).columns[0].tasks[0].key).toBe(
      "AP3-1",
    );

    // Commit brief with custom prefix
    const briefCustom = await agent
      .post("/ai/brief/commit")
      .send({
        workspaceId,
        idempotencyKey: `brief-custom-${tag}`,
        boardName: "Mobile App",
        keyPrefix: "mob",
        columns: [{ name: "Todo", category: "todo" }],
        sections: [],
        tasks: [
          {
            draftId: "d1",
            title: "Offline cache",
            description: "",
            columnCategory: "todo",
          },
        ],
      })
      .expect(201);
    expect((briefCustom.body.board as BoardDto).keyPrefix).toBe("MOB");
    expect((briefCustom.body.board as BoardDto).columns[0].tasks[0].key).toBe(
      "MOB-1",
    );

    // Duplicate custom prefix on brief commit -> 409 Conflict
    await agent
      .post("/ai/brief/commit")
      .send({
        workspaceId,
        idempotencyKey: `brief-dup-${tag}`,
        boardName: "Another Mobile App",
        keyPrefix: "MOB",
        columns: [{ name: "Todo", category: "todo" }],
        sections: [],
        tasks: [
          {
            draftId: "d1",
            title: "Push notifications",
            description: "",
            columnCategory: "todo",
          },
        ],
      })
      .expect(409);
  });

  it("enforces workspace-wide uniqueness and normalized format at the PostgreSQL database level", async () => {
    // Duplicate (workspaceId, keyPrefix) violates Board_workspaceId_keyPrefix_key -> P2002
    let duplicateError: unknown;
    try {
      await prisma.board.create({
        data: {
          workspaceId,
          name: "Direct DB Duplicate",
          keyPrefix: "PL",
          position: 99,
        },
      });
    } catch (err) {
      duplicateError = err;
    }
    expect(duplicateError).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((duplicateError as Prisma.PrismaClientKnownRequestError).code).toBe(
      "P2002",
    );

    // Lowercase or invalid format violates Board_keyPrefix_format_check
    await expect(
      prisma.$executeRaw`
        INSERT INTO "Board" ("id", "workspaceId", "name", "keyPrefix", "updatedAt")
        VALUES (${`chk-${tag}`}, ${workspaceId}, 'Bad Prefix', 'bad-key', NOW())
      `,
    ).rejects.toThrow(/Board_keyPrefix_format_check/);
  });

  it("preserves historical GitHub PR/commit/check references when a migrated board has legacy task keys", async () => {
    // Create two boards in workspace 2:
    // - Board A keeps prefix "GH" with task GH-1
    // - Board B simulates a pre-migration duplicate whose board.keyPrefix was deduplicated
    //   from "GH" -> "GH2" while preserving its existing task key "GH-1" and adding "GH2-2".
    const boardA = (
      await agent
        .post("/boards")
        .send({
          workspaceId: secondWorkspaceId,
          name: "Growth Hub",
          columns: [
            { name: "Todo", category: "todo" },
            { name: "Review", category: "review" },
          ],
        })
        .expect(201)
    ).body as BoardDto;
    expect(boardA.keyPrefix).toBe("GH");

    await agent
      .post(`/boards/${boardA.id}/tasks`)
      .send({
        columnId: boardA.columns[0].id,
        title: "Board A GH-1 task",
        expectedBoardRevision: boardA.revision,
      })
      .expect(201);

    const boardB = (
      await agent
        .post("/boards")
        .send({
          workspaceId: secondWorkspaceId,
          name: "Gateway Host",
          columns: [
            { name: "Todo", category: "todo" },
            { name: "Review", category: "review" },
          ],
        })
        .expect(201)
    ).body as BoardDto;
    expect(boardB.keyPrefix).toBe("GH2");

    // Seed a historical task "GH-1" directly on Board B (simulating pre-migration task key
    // preserved during deduplication) and advance nextTaskNumber so the next task is "GH2-2".
    const historicalTask = await prisma.task.create({
      data: {
        boardId: boardB.id,
        columnId: boardB.columns[0].id,
        taskKey: "GH-1",
        title: "Historical pre-migration task",
        position: 0,
      },
    });
    await prisma.board.update({
      where: { id: boardB.id },
      data: { nextTaskNumber: 2 },
    });

    // Create a post-migration task via API -> gets "GH2-2"
    const newTaskRes = await agent
      .post(`/boards/${boardB.id}/tasks`)
      .send({
        columnId: boardB.columns[0].id,
        title: "Post-migration task",
      })
      .expect(201);
    const newTaskId = newTaskRes.body.createdTaskId as string;
    const newTask = (newTaskRes.body.board as BoardDto).columns[0].tasks.find(
      (t) => t.id === newTaskId,
    )!;
    expect(newTask.key).toBe("GH2-2");

    // Link a GitHub repository to Board B
    const repoId = `88${Date.now().toString().slice(-7)}`;
    const installId = `66${Date.now().toString().slice(-5)}`;
    const linkRes = await agent
      .put(`/boards/${boardB.id}/github`)
      .send({
        installationId: installId,
        repositoryId: repoId,
        owner: "acme",
        repo: `gateway-${tag}`,
        autoMoveToReview: true,
        summarizeDiffs: false,
      })
      .expect(200);
    const secret = linkRes.body.webhookSecret as string;

    // 1. PR webhook referencing BOTH historical GH-1 and new GH2-2
    const prRaw = JSON.stringify({
      action: "opened",
      installation: { id: Number(installId) },
      repository: { id: Number(repoId), full_name: `acme/gateway-${tag}` },
      pull_request: {
        number: 101,
        title: "fix: resolve GH-1 and wire GH2-2",
        body: "Covers legacy and new task keys",
        state: "open",
        draft: false,
        merged: false,
        html_url: `https://github.com/acme/gateway-${tag}/pull/101`,
        head: { sha: "1111111111111111111111111111111111111111", ref: "fix/gh-1" },
        user: { login: "octocat" },
      },
    });
    const prRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-legacy-pr-${tag}`)
      .set("X-GitHub-Event", "pull_request")
      .set("X-Hub-Signature-256", signPayload(prRaw, secret))
      .send(prRaw)
      .expect(200);

    expect(prRes.body.linkedTaskKeys).toEqual(
      expect.arrayContaining(["GH-1", "GH2-2"]),
    );
    expect(prRes.body.movedToReviewTaskIds).toEqual(
      expect.arrayContaining([historicalTask.id, newTaskId]),
    );

    // 2. Push commit webhook referencing historical GH-1
    const pushRaw = JSON.stringify({
      ref: "refs/heads/fix/gh-1",
      installation: { id: Number(installId) },
      repository: { id: Number(repoId), full_name: `acme/gateway-${tag}` },
      commits: [
        {
          id: "2222222222222222222222222222222222222222",
          message: "chore(GH-1): preserve historical reference",
          url: `https://github.com/acme/gateway-${tag}/commit/2222222`,
        },
      ],
    });
    const pushRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-legacy-push-${tag}`)
      .set("X-GitHub-Event", "push")
      .set("X-Hub-Signature-256", signPayload(pushRaw, secret))
      .send(pushRaw)
      .expect(200);
    expect(pushRes.body.linkedTaskKeys).toContain("GH-1");

    // 3. Check run webhook referencing historical GH-1
    const checkRaw = JSON.stringify({
      action: "completed",
      installation: { id: Number(installId) },
      repository: { id: Number(repoId), full_name: `acme/gateway-${tag}` },
      check_run: {
        id: 7001,
        name: "Tests (GH-1)",
        status: "completed",
        conclusion: "success",
        head_sha: "3333333333333333333333333333333333333333",
        head_branch: "fix/gh-1",
      },
    });
    const checkRes = await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("Content-Type", "application/json")
      .set("X-GitHub-Delivery", `deliv-legacy-check-${tag}`)
      .set("X-GitHub-Event", "check_run")
      .set("X-Hub-Signature-256", signPayload(checkRaw, secret))
      .send(checkRaw)
      .expect(200);
    expect(checkRes.body.linkedTaskKeys).toContain("GH-1");

    // Verify Board A's GH-1 was NOT touched by Board B's repository webhooks
    const boardAAfter = (
      await agent.get(`/boards/${boardA.id}`).expect(200)
    ).body as BoardDto;
    expect(boardAAfter.columns[0].tasks).toHaveLength(1);
    expect(boardAAfter.columns[1].tasks).toHaveLength(0);
    const boardATaskLinks = await prisma.gitHubTaskLink.count({
      where: { boardId: boardA.id },
    });
    expect(boardATaskLinks).toBe(0);
  });

  it("handles null/undefined currentKeyPrefix and ignores malformed task keys in getBoardMatchablePrefixes", async () => {
    const board = (
      await agent
        .post("/boards")
        .send({
          workspaceId: secondWorkspaceId,
          name: "Malformed Key Guard",
          keyPrefix: "MKG",
          columns: [{ name: "Todo", category: "todo" }],
        })
        .expect(201)
    ).body as BoardDto;

    // Insert a mix of valid historical keys and malformed keys directly into the DB
    const malformedAndValid = [
      "LEG-1",
      "NODASH",
      "TRAIL-",
      "-42",
      "ZERO-0",
      "NONNUM-abc",
      "MULTI-DASH-1",
      "BAD SPACE-1",
      "TOOLONGPREFIX123-1",
    ];
    for (let i = 0; i < malformedAndValid.length; i++) {
      await prisma.task.create({
        data: {
          boardId: board.id,
          columnId: board.columns[0].id,
          taskKey: malformedAndValid[i],
          title: `Task ${i}`,
          position: i,
        },
      });
    }

    const githubService = app.get(GitHubService);

    // Null or undefined currentKeyPrefix does not throw and still extracts only valid task prefixes
    await expect(
      githubService.getBoardMatchablePrefixes(board.id, null),
    ).resolves.toEqual(["LEG"]);
    await expect(
      githubService.getBoardMatchablePrefixes(board.id, undefined),
    ).resolves.toEqual(["LEG"]);
    await expect(
      githubService.getBoardMatchablePrefixes(board.id, "   "),
    ).resolves.toEqual(["LEG"]);

    // Valid currentKeyPrefix is included alongside valid historical task key prefixes only
    const withCurrent = await githubService.getBoardMatchablePrefixes(
      board.id,
      " mkg ",
    );
    expect(withCurrent.sort()).toEqual(["LEG", "MKG"]);
  });

  it("deduplicates pre-existing duplicate prefixes deterministically in SQL migration without touching task keys", async () => {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        CREATE TEMP TABLE "MigrationBoardTest" (
          "id" TEXT PRIMARY KEY,
          "workspaceId" TEXT NOT NULL,
          "keyPrefix" TEXT NOT NULL,
          "position" INT NOT NULL,
          "createdAt" TIMESTAMP NOT NULL
        ) ON COMMIT DROP
      `);

      await tx.$executeRawUnsafe(`
        INSERT INTO "MigrationBoardTest" ("id", "workspaceId", "keyPrefix", "position", "createdAt")
        VALUES
          ('b1', 'ws1', 'PL',  0, '2026-01-01 00:00:00'),
          ('b2', 'ws1', 'pl',  1, '2026-01-02 00:00:00'),
          ('b3', 'ws1', 'PL2', 2, '2026-01-03 00:00:00'),
          ('b4', 'ws1', 'PL',  3, '2026-01-04 00:00:00'),
          ('b5', 'ws2', 'PL',  0, '2026-01-01 00:00:00')
      `);

      // Execute the exact normalization + deduplication logic from migration.sql
      await tx.$executeRawUnsafe(`
        UPDATE "MigrationBoardTest"
        SET "keyPrefix" = COALESCE(
          NULLIF(
            LEFT(REGEXP_REPLACE(UPPER(TRIM("keyPrefix")), '[^A-Z0-9]', '', 'g'), 12),
            ''
          ),
          'KAN'
        )
        WHERE "keyPrefix" !~ '^[A-Z0-9]{1,12}$';
      `);

      await tx.$executeRawUnsafe(`
        DO $$
        DECLARE
          rec RECORD;
          base_prefix TEXT;
          candidate TEXT;
          suffix INT;
          max_base_len INT;
        BEGIN
          FOR rec IN
            SELECT "id", "workspaceId", "keyPrefix"
            FROM (
              SELECT
                "id",
                "workspaceId",
                "keyPrefix",
                ROW_NUMBER() OVER (
                  PARTITION BY "workspaceId", "keyPrefix"
                  ORDER BY "createdAt" ASC, "position" ASC, "id" ASC
                ) AS rn
              FROM "MigrationBoardTest"
            ) ranked
            WHERE rn > 1
            ORDER BY "workspaceId", "keyPrefix", rn
          LOOP
            base_prefix := rec."keyPrefix";
            suffix := 2;
            LOOP
              max_base_len := GREATEST(1, 12 - LENGTH(suffix::text));
              candidate := LEFT(base_prefix, max_base_len) || suffix::text;
              EXIT WHEN NOT EXISTS (
                SELECT 1
                FROM "MigrationBoardTest"
                WHERE "workspaceId" = rec."workspaceId"
                  AND "keyPrefix" = candidate
              );
              suffix := suffix + 1;
            END LOOP;

            UPDATE "MigrationBoardTest"
            SET "keyPrefix" = candidate
            WHERE "id" = rec."id";
          END LOOP;
        END $$;
      `);

      return tx.$queryRawUnsafe<
        Array<{ id: string; workspaceId: string; keyPrefix: string }>
      >(
        `SELECT "id", "workspaceId", "keyPrefix" FROM "MigrationBoardTest" ORDER BY "id" ASC`,
      );
    });

    expect(result).toEqual([
      { id: "b1", workspaceId: "ws1", keyPrefix: "PL" },
      // b2 collided with b1 ('pl' -> 'PL') and skipped existing b3 ('PL2') -> 'PL3'
      { id: "b2", workspaceId: "ws1", keyPrefix: "PL3" },
      { id: "b3", workspaceId: "ws1", keyPrefix: "PL2" },
      { id: "b4", workspaceId: "ws1", keyPrefix: "PL4" },
      // Separate workspace keeps 'PL' untouched
      { id: "b5", workspaceId: "ws2", keyPrefix: "PL" },
    ]);
  });
});
