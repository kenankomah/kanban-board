import "dotenv/config";
import "reflect-metadata";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";
import type { BoardDto } from "../../shared/contracts";

describe("Phase 1 Kanban API integration (authenticated)", () => {
  const email = `p1-test-${crypto.randomUUID().slice(0, 8)}@test.local`;
  let app: INestApplication;
  let prisma: PrismaService;
  let agent: ReturnType<typeof request.agent>;
  let workspaceId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    agent = request.agent(app.getHttpServer());
    const reg = await agent
      .post("/auth/register")
      .send({
        email,
        name: "Phase1 Tester",
        password: "phase1-password-123",
        workspaceName: "Phase1 Workspace",
      })
      .expect(201);
    workspaceId = reg.body.workspaces[0].id as string;
  });

  afterAll(async () => {
    if (prisma) {
      if (workspaceId) {
        await prisma.workspace.deleteMany({ where: { id: workspaceId } });
      }
      await prisma.user.deleteMany({ where: { email } });
    }
    if (app) {
      await app.close();
    }
  });

  test("health endpoint reports database connectivity", async () => {
    const res = await request(app.getHttpServer()).get("/health").expect(200);
    expect(res.body).toMatchObject({ status: "ok", database: "connected" });
  });

  test("board CRUD preserves workflow category across column renames and rejects duplicates", async () => {
    const createdRes = await agent
      .post("/boards")
      .send({
        workspaceId,
        name: "CompanyLens",
        columns: [{ name: "Todo" }, { name: "Review" }, { name: "Done" }],
      })
      .expect(201);

    const board = createdRes.body as BoardDto;
    expect(board.revision).toBe(1);
    expect(board.columns.map((c) => c.category)).toEqual([
      "todo",
      "review",
      "done",
    ]);

    const updatedRes = await agent
      .patch(`/boards/${board.id}`)
      .send({
        name: "CompanyLens UK",
        expectedBoardRevision: board.revision,
        columns: [
          { id: board.columns[0].id, name: "Todo" },
          { id: board.columns[1].id, name: "QA Check" },
          { id: board.columns[2].id, name: "Shipped" },
        ],
      })
      .expect(200);

    const updated = updatedRes.body as BoardDto;
    expect(updated.revision).toBe(2);
    expect(updated.columns.map((c) => [c.name, c.category])).toEqual([
      ["Todo", "todo"],
      ["QA Check", "review"],
      ["Shipped", "done"],
    ]);

    await agent
      .patch(`/boards/${board.id}`)
      .send({
        name: "CompanyLens UK",
        expectedBoardRevision: updated.revision,
        columns: [
          { id: board.columns[0].id, name: "Todo" },
          { id: board.columns[1].id, name: "  todo  " },
        ],
      })
      .expect(400);
  });

  test("task creation, edit, subtask toggle, empty-column move and cross-board rejection", async () => {
    const boardA = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Alpha Board",
          columns: [{ name: "Todo" }, { name: "Empty Lane" }],
        })
        .expect(201)
    ).body as BoardDto;

    const boardB = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Beta Board",
          columns: [{ name: "Todo" }],
        })
        .expect(201)
    ).body as BoardDto;

    const create1 = await agent
      .post(`/boards/${boardA.id}/tasks`)
      .send({
        columnId: boardA.columns[0].id,
        title: "First card",
        description: "Keep leading zeros",
        subtasks: [{ title: "Add test", isCompleted: false }],
        expectedBoardRevision: boardA.revision,
      })
      .expect(201);

    const task1Id = create1.body.createdTaskId as string;
    const afterCreate1 = create1.body.board as BoardDto;
    expect(afterCreate1.revision).toBe(2);
    expect(afterCreate1.columns[0].tasks[0].key).toBe("AB-1");

    const subtaskId = afterCreate1.columns[0].tasks[0].subtasks[0].id;
    const afterToggle = (
      await agent
        .patch(`/tasks/${task1Id}/subtasks/${subtaskId}`)
        .send({
          isCompleted: true,
          expectedBoardRevision: afterCreate1.revision,
        })
        .expect(200)
    ).body as BoardDto;
    expect(afterToggle.columns[0].tasks[0].subtasks[0].isCompleted).toBe(true);

    await agent
      .post(`/tasks/${task1Id}/move`)
      .send({
        targetColumnId: boardB.columns[0].id,
        beforeTaskId: null,
        expectedBoardRevision: afterToggle.revision,
      })
      .expect(400);

    const afterMove = (
      await agent
        .post(`/tasks/${task1Id}/move`)
        .send({
          targetColumnId: boardA.columns[1].id,
          beforeTaskId: null,
          expectedBoardRevision: afterToggle.revision,
        })
        .expect(200)
    ).body as BoardDto;
    expect(afterMove.columns[0].tasks).toHaveLength(0);
    expect(afterMove.columns[1].tasks.map((t) => t.id)).toEqual([task1Id]);
  });

  test("two competing moves on the same revision yield one 200 and one 409 without losing or duplicating cards", async () => {
    const board = (
      await agent
        .post("/boards")
        .send({
          workspaceId,
          name: "Race Board",
          columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Review" }],
        })
        .expect(201)
    ).body as BoardDto;

    const c1 = await agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: board.columns[0].id,
        title: "Card One",
        description: "",
        subtasks: [],
      })
      .expect(201);
    const taskOneId = c1.body.createdTaskId as string;

    const c2 = await agent
      .post(`/boards/${board.id}/tasks`)
      .send({
        columnId: board.columns[0].id,
        title: "Card Two",
        description: "",
        subtasks: [],
      })
      .expect(201);
    const taskTwoId = c2.body.createdTaskId as string;
    const sharedRevision = (c2.body.board as BoardDto).revision;

    const [resA, resB] = await Promise.all([
      agent.post(`/tasks/${taskOneId}/move`).send({
        targetColumnId: board.columns[1].id,
        beforeTaskId: null,
        expectedBoardRevision: sharedRevision,
      }),
      agent.post(`/tasks/${taskTwoId}/move`).send({
        targetColumnId: board.columns[2].id,
        beforeTaskId: null,
        expectedBoardRevision: sharedRevision,
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const loser = resA.status === 409 ? resA : resB;
    expect(loser.body.latestRevision).toBe(sharedRevision + 1);
    expect(loser.body.board.revision).toBe(sharedRevision + 1);

    const latest = (await agent.get(`/boards/${board.id}`).expect(200))
      .body as BoardDto;
    const allIds = latest.columns.flatMap((c) => c.tasks.map((t) => t.id));
    expect(allIds.sort()).toEqual([taskOneId, taskTwoId].sort());
  });

  test("idempotent import creates boards once even when submitted twice", async () => {
    const key = `import-test-${crypto.randomUUID()}`;
    const payload = {
      workspaceId,
      idempotencyKey: key,
      boards: [
        {
          name: "Imported Local Board",
          columns: [
            {
              name: "Todo",
              tasks: [
                {
                  title: "Migrated card",
                  description: "From browser storage",
                  subtasks: [{ title: "Verify data", isCompleted: true }],
                },
              ],
            },
          ],
        },
      ],
    };

    const first = await agent
      .post("/boards/import")
      .send(payload)
      .expect(201);
    expect(first.body.duplicate).toBe(false);
    expect(first.body.boards).toHaveLength(1);
    const createdId = first.body.boards[0].id as string;

    const second = await agent
      .post("/boards/import")
      .send(payload)
      .expect(201);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.boards).toHaveLength(1);
    expect(second.body.boards[0].id).toBe(createdId);
  });
});
