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
import { PrismaService } from "../src/prisma/prisma.service";
import type {
  AskBoardResponse,
  BoardDto,
  IndexDocumentResponse,
  SearchKnowledgeResponse,
} from "../../shared/contracts";

const briefPath = path.resolve(
  __dirname,
  "..",
  "..",
  "fixtures",
  "companylens-brief.md",
);

describe("Phase 6 Project Memory with RAG (pgvector + tsvector)", () => {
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
    const email = `p6-${label}-${runId}@test.local`;
    createdEmails.push(email);
    const agent = request.agent(app.getHttpServer());
    const res = await agent
      .post("/auth/register")
      .send({
        email,
        name: `P6 ${label}`,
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

  test("incremental heading-aligned indexing, superseded/deleted chunk removal, and strict workspace/board/visibility isolation", async () => {
    const owner = await registerUser("owner");
    const editor = await registerUser("editor");
    const outsider = await registerUser("outsider");

    // Invite editor to owner's workspace
    const inv = await owner.agent
      .post(`/workspaces/${owner.workspaceId}/invitations`)
      .send({ email: editor.email, role: "editor" })
      .expect(201);
    await editor.agent
      .post("/invitations/accept")
      .send({ token: inv.body.token })
      .expect(200);

    // Create two boards in owner's workspace (Board A and Board B)
    const boardARes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "CompanyLens Board A",
        columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }],
      })
      .expect(201);
    const boardA = boardARes.body as BoardDto;

    const boardBRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "Other Board B",
        columns: [{ name: "Todo" }, { name: "Done" }],
      })
      .expect(201);
    const boardB = boardBRes.body as BoardDto;

    const briefMarkdown = fs.readFileSync(briefPath, "utf8");

    // 1. Index CompanyLens brief on Board A
    const createRes = await owner.agent
      .post(`/boards/${boardA.id}/documents`)
      .send({
        title: "CompanyLens Brief",
        content: briefMarkdown,
        sourceType: "brief",
        visibility: "board",
      })
      .expect(201);
    const created = createRes.body as IndexDocumentResponse;
    expect(created.unchanged).toBe(false);
    expect(created.reindexedChunks).toBe(4);
    expect(created.reusedChunks).toBe(0);
    expect(created.document.version).toBe(1);

    // 2. Re-updating with identical content is an incremental no-op (0 chunks re-indexed)
    const noopRes = await owner.agent
      .patch(`/documents/${created.document.id}`)
      .send({ content: briefMarkdown })
      .expect(200);
    const noop = noopRes.body as IndexDocumentResponse;
    expect(noop.unchanged).toBe(true);
    expect(noop.reindexedChunks).toBe(0);
    expect(noop.reusedChunks).toBe(4);

    // 3. Updating ONLY one section reuses 3 unchanged chunks, re-indexes 1, and removes superseded text
    const updatedMarkdown = briefMarkdown.replace(
      "We chose PostgreSQL to keep relational company records and searchable\ndocument embeddings in one database using pgvector.",
      "We chose PostgreSQL with pgvector to unify relational company records and semantic search vectors. Superseded-token-check: v2-active.",
    );
    const updateRes = await owner.agent
      .patch(`/documents/${created.document.id}`)
      .send({ content: updatedMarkdown })
      .expect(200);
    const updated = updateRes.body as IndexDocumentResponse;
    expect(updated.unchanged).toBe(false);
    expect(updated.document.version).toBe(2);
    expect(updated.reusedChunks).toBe(3);
    expect(updated.reindexedChunks).toBe(1);

    // Confirm no v1 chunks remain in PostgreSQL
    const oldChunks = await prisma.documentChunk.count({
      where: { documentId: created.document.id, documentVersion: 1 },
    });
    expect(oldChunks).toBe(0);

    // 4. Add a Board B-only doc, a Workspace-wide doc, and an Owner-only PRIVATE doc
    const boardBDocRes = await owner.agent
      .post(`/boards/${boardB.id}/documents`)
      .send({
        title: "Board B Secret Roadmap",
        content: "# Board B\n\n## Alpha Launch\nTop secret zebra-cobalt launch code only for Board B.",
        visibility: "board",
      })
      .expect(201);
    const boardBDocId = (boardBDocRes.body as IndexDocumentResponse).document.id;

    await owner.agent
      .post(`/boards/${boardA.id}/documents`)
      .send({
        title: "Workspace Engineering Handbook",
        content: "# Handbook\n\n## Deployment Policy\nAll services deploy via immutable container tags and blue-green rollouts.",
        visibility: "workspace",
      })
      .expect(201);

    await owner.agent
      .post(`/boards/${boardA.id}/documents`)
      .send({
        title: "Owner Private Scratchpad",
        content: "# Private\n\n## Personal Notes\nPrivate-obsidian-note visible strictly to the owner.",
        visibility: "private",
      })
      .expect(201);

    // Cross-board isolation: searching Board A must NOT return Board B's zebra-cobalt doc
    const leakBoardB = await owner.agent
      .post(`/boards/${boardA.id}/knowledge/search`)
      .send({ query: "zebra-cobalt launch code", mode: "hybrid" })
      .expect(200);
    expect((leakBoardB.body as SearchKnowledgeResponse).results).toHaveLength(0);

    // Workspace-scoped doc IS visible on Board B too
    const wsVisibleOnB = await editor.agent
      .post(`/boards/${boardB.id}/knowledge/search`)
      .send({ query: "immutable container tags deployment policy", mode: "hybrid" })
      .expect(200);
    expect(
      (wsVisibleOnB.body as SearchKnowledgeResponse).results.some(
        (r) => r.documentTitle === "Workspace Engineering Handbook",
      ),
    ).toBe(true);

    // PRIVATE visibility isolation: Owner sees private doc, Editor in same workspace does NOT
    const ownerPrivateSearch = await owner.agent
      .post(`/boards/${boardA.id}/knowledge/search`)
      .send({ query: "Private-obsidian-note", mode: "hybrid" })
      .expect(200);
    expect(
      (ownerPrivateSearch.body as SearchKnowledgeResponse).results.some(
        (r) => r.documentTitle === "Owner Private Scratchpad",
      ),
    ).toBe(true);

    const editorPrivateSearch = await editor.agent
      .post(`/boards/${boardA.id}/knowledge/search`)
      .send({ query: "Private-obsidian-note", mode: "hybrid" })
      .expect(200);
    expect(
      (editorPrivateSearch.body as SearchKnowledgeResponse).results,
    ).toHaveLength(0);

    // Cross-workspace isolation: Outsider gets 404 on Board A search & ask
    await outsider.agent
      .post(`/boards/${boardA.id}/knowledge/search`)
      .send({ query: "PostgreSQL", mode: "hybrid" })
      .expect(404);
    await outsider.agent
      .post(`/boards/${boardA.id}/ask`)
      .send({ question: "Why did we choose PostgreSQL?" })
      .expect(404);

    // 5. Deleting a document immediately removes its indexed chunks
    await owner.agent.delete(`/documents/${boardBDocId}`).expect(200);
    const remainingChunks = await prisma.documentChunk.count({
      where: { documentId: boardBDocId },
    });
    expect(remainingChunks).toBe(0);
    const afterDeleteSearch = await owner.agent
      .post(`/boards/${boardB.id}/knowledge/search`)
      .send({ query: "zebra-cobalt", mode: "hybrid" })
      .expect(200);
    expect(
      (afterDeleteSearch.body as SearchKnowledgeResponse).results,
    ).toHaveLength(0);
  });

  test("hybrid FTS + pgvector outperforms keyword-only baseline, separates exact SQL from RAG, and abstains on missing evidence", async () => {
    const owner = await registerUser("bench-owner");

    const boardRes = await owner.agent
      .post("/boards")
      .send({
        workspaceId: owner.workspaceId,
        name: "CompanyLens Delivery",
        columns: [{ name: "Todo" }, { name: "Doing" }, { name: "Done" }],
      })
      .expect(201);
    const board = boardRes.body as BoardDto;
    const todoCol = board.columns[0];

    // Create two tasks with a dependency (t2 blocked by t1)
    const t1Res = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: todoCol.id, title: "Build company lookup", priority: "high" })
      .expect(201);
    const t2Res = await owner.agent
      .post(`/boards/${board.id}/tasks`)
      .send({ columnId: todoCol.id, title: "Render filing timeline", priority: "medium" })
      .expect(201);
    await prisma.taskDependency.create({
      data: {
        boardId: board.id,
        taskId: t2Res.body.createdTaskId,
        dependsOnTaskId: t1Res.body.createdTaskId,
      },
    });

    // Index fixtures/companylens-brief.md
    const briefMarkdown = fs.readFileSync(briefPath, "utf8");
    await owner.agent
      .post(`/boards/${board.id}/documents`)
      .send({
        title: "CompanyLens Specification",
        content: briefMarkdown,
        sourceType: "brief",
        visibility: "board",
      })
      .expect(201);

    // 1. Benchmark hybrid (FTS + pgvector) vs keyword-only FTS baseline on paraphrase + exact queries
    const benchmarkCases = [
      {
        query: "Why unify relational storage and search vectors in one datastore?",
        expectedAnchor: "architecture-decision",
      },
      {
        query: "How should UK identifiers with leading zeroes be formatted as text?",
        expectedAnchor: "company-identity",
      },
      {
        query: "Should bookmarking a permalink deep route open the corporate page?",
        expectedAnchor: "company-profile",
      },
      {
        query: "Are liquidated termination events kept separate from chronological history?",
        expectedAnchor: "filing-timeline",
      },
    ];

    let keywordHitsAt3 = 0;
    let hybridHitsAt3 = 0;

    for (const testCase of benchmarkCases) {
      const kwRes = await owner.agent
        .post(`/boards/${board.id}/knowledge/search`)
        .send({ query: testCase.query, limit: 3, mode: "keyword" })
        .expect(200);
      const hybRes = await owner.agent
        .post(`/boards/${board.id}/knowledge/search`)
        .send({ query: testCase.query, limit: 3, mode: "hybrid" })
        .expect(200);

      const kwAnchors = (kwRes.body as SearchKnowledgeResponse).results.map(
        (r) => r.anchor,
      );
      const hybAnchors = (hybRes.body as SearchKnowledgeResponse).results.map(
        (r) => r.anchor,
      );

      if (kwAnchors.includes(testCase.expectedAnchor)) keywordHitsAt3++;
      if (hybAnchors.includes(testCase.expectedAnchor)) hybridHitsAt3++;
    }

    // Hybrid must achieve strong recall and strictly outperform keyword-only FTS on paraphrase queries
    expect(hybridHitsAt3).toBe(benchmarkCases.length);
    expect(hybridHitsAt3).toBeGreaterThan(keywordHitsAt3);

    // 2. Exact SQL route: "What tasks are currently blocked?"
    const sqlAskRes = await owner.agent
      .post(`/boards/${board.id}/ask`)
      .send({ question: "What tasks are currently blocked?" })
      .expect(200);
    const sqlAsk = sqlAskRes.body as AskBoardResponse;
    expect(sqlAsk.route).toBe("sql");
    expect(sqlAsk.abstained).toBe(false);
    expect(sqlAsk.answer).toContain("Render filing timeline");
    expect(sqlAsk.citations).toHaveLength(1);
    expect(sqlAsk.citations[0].kind).toBe("task");
    if (sqlAsk.citations[0].kind === "task") {
      expect(sqlAsk.citations[0].taskId).toBe(t2Res.body.createdTaskId);
    }

    // 3. Semantic RAG route: "Why did we choose PostgreSQL?" -> server-constructed citation
    const ragAskRes = await owner.agent
      .post(`/boards/${board.id}/ask`)
      .send({ question: "Why did we choose PostgreSQL?" })
      .expect(200);
    const ragAsk = ragAskRes.body as AskBoardResponse;
    expect(ragAsk.route).toBe("rag");
    expect(ragAsk.abstained).toBe(false);
    expect(ragAsk.answer).toContain("pgvector");
    expect(ragAsk.citations.length).toBeGreaterThanOrEqual(1);
    expect(ragAsk.citations[0].kind).toBe("document");
    if (ragAsk.citations[0].kind === "document") {
      expect(ragAsk.citations[0].anchor).toBe("architecture-decision");
      expect(ragAsk.citations[0].url).toMatch(/^#doc-.+#architecture-decision$/);
    }

    // 4. Strict abstention on missing evidence
    const abstainRes = await owner.agent
      .post(`/boards/${board.id}/ask`)
      .send({ question: "What is the cafeteria lunch menu on Mars?" })
      .expect(200);
    const abstain = abstainRes.body as AskBoardResponse;
    expect(abstain.route).toBe("rag");
    expect(abstain.abstained).toBe(true);
    expect(abstain.citations).toHaveLength(0);
    expect(abstain.answer).toMatch(/could not find grounded evidence/i);
  });
});
