import crypto from "node:crypto";
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  DocumentSourceType,
  DocumentVisibility,
  Prisma,
  WorkflowCategory,
} from "@prisma/client";
import { z } from "zod";
import {
  buildHeadingAlignedChunks,
  normalizeMarkdownContent,
  parseDocumentSections,
} from "../../../shared/knowledge-chunking";
import {
  type AskBoardInput,
  type AskBoardResponse,
  type CreateDocumentInput,
  type DocumentCitationDto,
  type DocumentDto,
  type DocumentSourceTypeDto,
  type DocumentVisibilityDto,
  type IndexDocumentResponse,
  type KnowledgeCitationDto,
  type RetrievalModeDto,
  type SearchKnowledgeInput,
  type SearchKnowledgeResponse,
  type TaskCitationDto,
  type UpdateDocumentInput,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import {
  AI_MODEL_PROVIDER,
  type AiModelProvider,
} from "../ai/ai-provider.interface";
import {
  AccessPolicyService,
  type AuthenticatedActor,
} from "../auth/policies";
import {
  fromPrismaCategory,
  fromPrismaPriority,
} from "../boards/board-mapper";
import { PrismaService } from "../prisma/prisma.service";
import {
  EMBEDDING_PROVIDER,
  toPgVectorLiteral,
  type EmbeddingProvider,
} from "./embedding-provider";

const ASK_PROMPT_VERSION = "ask-board-v1";
const MIN_VECTOR_SIMILARITY = 0.24;
const RRF_K = 40;

const groundedAnswerSchema = z.object({
  abstained: z.boolean(),
  answer: z.string().trim().min(1).max(4000),
});

function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function toPrismaVisibility(v: DocumentVisibilityDto): DocumentVisibility {
  switch (v) {
    case "workspace":
      return DocumentVisibility.WORKSPACE;
    case "private":
      return DocumentVisibility.PRIVATE;
    default:
      return DocumentVisibility.BOARD;
  }
}

function fromPrismaVisibility(v: DocumentVisibility): DocumentVisibilityDto {
  switch (v) {
    case DocumentVisibility.WORKSPACE:
      return "workspace";
    case DocumentVisibility.PRIVATE:
      return "private";
    default:
      return "board";
  }
}

function toPrismaSourceType(s: DocumentSourceTypeDto): DocumentSourceType {
  switch (s) {
    case "brief":
      return DocumentSourceType.BRIEF;
    case "adr":
      return DocumentSourceType.ADR;
    case "notes":
      return DocumentSourceType.NOTES;
    default:
      return DocumentSourceType.MARKDOWN;
  }
}

function fromPrismaSourceType(s: DocumentSourceType): DocumentSourceTypeDto {
  switch (s) {
    case DocumentSourceType.BRIEF:
      return "brief";
    case DocumentSourceType.ADR:
      return "adr";
    case DocumentSourceType.NOTES:
      return "notes";
    default:
      return "markdown";
  }
}

function makeExcerpt(content: string, maxLen = 280): string {
  const lines = content.split("\n");
  // Drop redundant headingPath first line when present
  const body = lines.length > 1 ? lines.slice(1).join(" ").trim() : content.trim();
  const compact = body.replace(/\s+/g, " ");
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1).trimEnd()}…`;
}

function classifyQuestionRoute(question: string): "sql" | "rag" | "hybrid" {
  const q = question.toLowerCase();
  const asksSql =
    /\b(how many|count|total|status|column|columns|in progress|in review|done|todo|backlog|blocked|blocking|blocker|blockers|dependencies|dependency|depends on|assigned|assignee|claimed|urgent|high priority|next task|overdue|left|remaining|progress)\b/.test(
      q,
    );
  const asksRag =
    /\b(why|decision|decisions|rationale|architecture|adr|chose|choose|specification|spec|brief|requirement|requirements|policy|guideline|how should|explain|background|context|stored|store|format|strike-off|dissolution|pgvector|postgres|postgresql)\b/.test(
      q,
    );

  if (asksSql && asksRag) return "hybrid";
  if (asksSql) return "sql";
  return "rag";
}

interface RawSearchRow {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  documentVersion: number;
  visibility: DocumentVisibility;
  headingPath: string;
  anchor: string;
  content: string;
  ftsScore: number;
  vectorScore: number;
}

@Injectable()
export class KnowledgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    @Inject(EMBEDDING_PROVIDER)
    private readonly embeddings: EmbeddingProvider,
    @Inject(AI_MODEL_PROVIDER)
    private readonly aiProvider: AiModelProvider,
  ) {}

  private serializeDocument(row: {
    id: string;
    workspaceId: string;
    boardId: string | null;
    createdByUserId: string | null;
    title: string;
    sourceType: DocumentSourceType;
    visibility: DocumentVisibility;
    content: string;
    contentHash: string;
    version: number;
    embeddingModel: string;
    createdAt: Date;
    updatedAt: Date;
    _count?: { sections: number; chunks: number };
  }): DocumentDto {
    return {
      id: row.id,
      workspaceId: row.workspaceId,
      boardId: row.boardId,
      createdByUserId: row.createdByUserId,
      title: row.title,
      sourceType: fromPrismaSourceType(row.sourceType),
      visibility: fromPrismaVisibility(row.visibility),
      content: row.content,
      contentHash: row.contentHash,
      version: row.version,
      embeddingModel: row.embeddingModel,
      sectionCount: row._count?.sections ?? 0,
      chunkCount: row._count?.chunks ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async listBoardDocuments(
    actor: AuthenticatedActor,
    boardId: string,
  ): Promise<DocumentDto[]> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:read",
    );

    const rows = await this.prisma.document.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        AND: [
          {
            OR: [
              { boardId },
              { boardId: null, visibility: DocumentVisibility.WORKSPACE },
            ],
          },
          {
            OR: [
              { visibility: { not: DocumentVisibility.PRIVATE } },
              { createdByUserId: actor.id },
            ],
          },
        ],
      },
      orderBy: [{ updatedAt: "desc" }],
      include: {
        _count: { select: { sections: true, chunks: true } },
      },
    });

    return rows.map((row) => this.serializeDocument(row));
  }

  async createBoardDocument(
    actor: AuthenticatedActor,
    boardId: string,
    input: CreateDocumentInput,
  ): Promise<IndexDocumentResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:update",
    );

    const normalizedContent = normalizeMarkdownContent(input.content);
    const contentHash = sha256(normalizedContent);
    const visibility = toPrismaVisibility(input.visibility);
    const sourceType = toPrismaSourceType(input.sourceType);
    const targetBoardId =
      visibility === DocumentVisibility.WORKSPACE ? null : boardId;

    const sections = parseDocumentSections(input.title, normalizedContent);
    const chunks = buildHeadingAlignedChunks(sections);
    const chunkHashes = chunks.map((c) => sha256(c.content));

    const vectors = await this.embeddings.embedTexts(
      chunks.map((c) => c.content),
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const doc = await tx.document.create({
        data: {
          workspaceId,
          boardId: targetBoardId,
          createdByUserId: actor.id,
          title: input.title.trim(),
          sourceType,
          visibility,
          content: normalizedContent,
          contentHash,
          version: 1,
          embeddingModel: this.embeddings.modelName,
        },
      });

      const sectionIds: string[] = [];
      for (const sec of sections) {
        const createdSec = await tx.documentSection.create({
          data: {
            documentId: doc.id,
            version: 1,
            heading: sec.heading,
            headingPath: sec.headingPath,
            anchor: sec.anchor,
            content: sec.content,
            contentHash: sha256(sec.content),
            position: sec.position,
          },
          select: { id: true },
        });
        sectionIds.push(createdSec.id);
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const vecLiteral = toPgVectorLiteral(vectors[i]);
        const chunkId = crypto.randomUUID();
        const sectionId = sectionIds[chunk.sectionIndex];

        await tx.$executeRaw`
          INSERT INTO "DocumentChunk" (
            "id", "documentId", "sectionId", "workspaceId", "boardId",
            "visibility", "ownerUserId", "documentVersion",
            "headingPath", "anchor", "content", "contentHash",
            "tokenCount", "position", "embeddingModel",
            "searchVector", "embedding", "createdAt"
          ) VALUES (
            ${chunkId},
            ${doc.id},
            ${sectionId},
            ${workspaceId},
            ${targetBoardId},
            ${visibility}::"DocumentVisibility",
            ${actor.id},
            ${1},
            ${chunk.headingPath},
            ${chunk.anchor},
            ${chunk.content},
            ${chunkHashes[i]},
            ${chunk.tokenCount},
            ${chunk.position},
            ${this.embeddings.modelName},
            to_tsvector('english', ${chunk.content}),
            ${vecLiteral}::vector,
            NOW()
          )
        `;
      }

      await this.activity.record(tx, {
        workspaceId,
        boardId: targetBoardId ?? boardId,
        actor,
        entityType: "document",
        entityId: doc.id,
        action: "document.created",
        changes: {
          title: doc.title,
          visibility: input.visibility,
          version: 1,
          chunkCount: chunks.length,
        },
      });

      return tx.document.findUniqueOrThrow({
        where: { id: doc.id },
        include: { _count: { select: { sections: true, chunks: true } } },
      });
    });

    return {
      document: this.serializeDocument(created),
      unchanged: false,
      reusedChunks: 0,
      reindexedChunks: chunks.length,
    };
  }

  /**
   * Incrementally re-indexes a document:
   * - If contentHash and embeddingModel are unchanged -> 0 re-embedded chunks.
   * - If content changed -> reuses embeddings for unchanged chunk hashes,
   *   computes embeddings only for changed/new chunks, and removes all
   *   superseded sections/chunks in one transaction.
   */
  async updateDocument(
    actor: AuthenticatedActor,
    documentId: string,
    input: UpdateDocumentInput,
  ): Promise<IndexDocumentResponse> {
    const existing = await this.prisma.document.findFirst({
      where: { id: documentId, archivedAt: null },
      include: { _count: { select: { sections: true, chunks: true } } },
    });
    if (!existing) {
      throw new NotFoundException(`Document "${documentId}" was not found.`);
    }

    await this.policy.requireWorkspaceAccess(
      actor,
      existing.workspaceId,
      "board:update",
    );
    if (
      existing.visibility === DocumentVisibility.PRIVATE &&
      existing.createdByUserId !== actor.id
    ) {
      throw new NotFoundException(`Document "${documentId}" was not found.`);
    }

    const nextTitle = input.title?.trim() ?? existing.title;
    const nextContent =
      input.content !== undefined
        ? normalizeMarkdownContent(input.content)
        : existing.content;
    const nextContentHash = sha256(nextContent);
    const nextVisibility = input.visibility
      ? toPrismaVisibility(input.visibility)
      : existing.visibility;
    const nextSourceType = input.sourceType
      ? toPrismaSourceType(input.sourceType)
      : existing.sourceType;
    const nextBoardId =
      nextVisibility === DocumentVisibility.WORKSPACE ? null : existing.boardId;

    const sameContent =
      nextContentHash === existing.contentHash &&
      existing.embeddingModel === this.embeddings.modelName;

    if (
      sameContent &&
      nextTitle === existing.title &&
      nextVisibility === existing.visibility &&
      nextSourceType === existing.sourceType
    ) {
      return {
        document: this.serializeDocument(existing),
        unchanged: true,
        reusedChunks: existing._count.chunks,
        reindexedChunks: 0,
      };
    }

    // Load existing chunk vectors by contentHash so unchanged sections are reused
    const existingChunkVectors = await this.prisma.$queryRaw<
      Array<{ contentHash: string; embeddingText: string }>
    >`
      SELECT "contentHash", "embedding"::text AS "embeddingText"
      FROM "DocumentChunk"
      WHERE "documentId" = ${existing.id}
        AND "embeddingModel" = ${this.embeddings.modelName}
        AND "embedding" IS NOT NULL
    `;
    const cachedVectors = new Map(
      existingChunkVectors.map((row) => [row.contentHash, row.embeddingText]),
    );

    const sections = parseDocumentSections(nextTitle, nextContent);
    const chunks = buildHeadingAlignedChunks(sections);
    const chunkHashes = chunks.map((c) => sha256(c.content));

    const missingIndices: number[] = [];
    const missingTexts: string[] = [];
    for (let i = 0; i < chunks.length; i++) {
      if (!cachedVectors.has(chunkHashes[i])) {
        missingIndices.push(i);
        missingTexts.push(chunks[i].content);
      }
    }

    const freshVectors =
      missingTexts.length > 0
        ? await this.embeddings.embedTexts(missingTexts)
        : [];
    const vectorLiterals: string[] = new Array(chunks.length);
    for (let i = 0; i < chunks.length; i++) {
      const cached = cachedVectors.get(chunkHashes[i]);
      if (cached) {
        vectorLiterals[i] = cached;
      }
    }
    for (let k = 0; k < missingIndices.length; k++) {
      vectorLiterals[missingIndices[k]] = toPgVectorLiteral(freshVectors[k]);
    }

    const nextVersion = existing.version + 1;
    const reusedChunks = chunks.length - missingIndices.length;
    const reindexedChunks = missingIndices.length;

    const updated = await this.prisma.$transaction(async (tx) => {
      // Delete superseded sections and chunks before inserting the new version
      await tx.documentChunk.deleteMany({ where: { documentId: existing.id } });
      await tx.documentSection.deleteMany({
        where: { documentId: existing.id },
      });

      await tx.document.update({
        where: { id: existing.id },
        data: {
          title: nextTitle,
          boardId: nextBoardId,
          visibility: nextVisibility,
          sourceType: nextSourceType,
          content: nextContent,
          contentHash: nextContentHash,
          version: nextVersion,
          embeddingModel: this.embeddings.modelName,
        },
      });

      const sectionIds: string[] = [];
      for (const sec of sections) {
        const createdSec = await tx.documentSection.create({
          data: {
            documentId: existing.id,
            version: nextVersion,
            heading: sec.heading,
            headingPath: sec.headingPath,
            anchor: sec.anchor,
            content: sec.content,
            contentHash: sha256(sec.content),
            position: sec.position,
          },
          select: { id: true },
        });
        sectionIds.push(createdSec.id);
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const chunkId = crypto.randomUUID();
        const sectionId = sectionIds[chunk.sectionIndex];

        await tx.$executeRaw`
          INSERT INTO "DocumentChunk" (
            "id", "documentId", "sectionId", "workspaceId", "boardId",
            "visibility", "ownerUserId", "documentVersion",
            "headingPath", "anchor", "content", "contentHash",
            "tokenCount", "position", "embeddingModel",
            "searchVector", "embedding", "createdAt"
          ) VALUES (
            ${chunkId},
            ${existing.id},
            ${sectionId},
            ${existing.workspaceId},
            ${nextBoardId},
            ${nextVisibility}::"DocumentVisibility",
            ${existing.createdByUserId ?? actor.id},
            ${nextVersion},
            ${chunk.headingPath},
            ${chunk.anchor},
            ${chunk.content},
            ${chunkHashes[i]},
            ${chunk.tokenCount},
            ${chunk.position},
            ${this.embeddings.modelName},
            to_tsvector('english', ${chunk.content}),
            ${vectorLiterals[i]}::vector,
            NOW()
          )
        `;
      }

      await this.activity.record(tx, {
        workspaceId: existing.workspaceId,
        boardId: nextBoardId,
        actor,
        entityType: "document",
        entityId: existing.id,
        action: "document.updated",
        changes: {
          title: nextTitle,
          version: nextVersion,
          reusedChunks,
          reindexedChunks,
        },
      });

      return tx.document.findUniqueOrThrow({
        where: { id: existing.id },
        include: { _count: { select: { sections: true, chunks: true } } },
      });
    });

    return {
      document: this.serializeDocument(updated),
      unchanged: false,
      reusedChunks,
      reindexedChunks,
    };
  }

  async deleteDocument(
    actor: AuthenticatedActor,
    documentId: string,
  ): Promise<{ deletedId: string }> {
    const existing = await this.prisma.document.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        workspaceId: true,
        boardId: true,
        title: true,
        visibility: true,
        createdByUserId: true,
      },
    });
    if (!existing) {
      throw new NotFoundException(`Document "${documentId}" was not found.`);
    }

    await this.policy.requireWorkspaceAccess(
      actor,
      existing.workspaceId,
      "board:update",
    );
    if (
      existing.visibility === DocumentVisibility.PRIVATE &&
      existing.createdByUserId !== actor.id
    ) {
      throw new ForbiddenException("Cannot delete another user's private doc.");
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.document.delete({ where: { id: existing.id } });
      await this.activity.record(tx, {
        workspaceId: existing.workspaceId,
        boardId: existing.boardId,
        actor,
        entityType: "document",
        entityId: existing.id,
        action: "document.deleted",
        changes: { title: existing.title },
      });
    });

    return { deletedId: existing.id };
  }

  /**
   * Strict pre-model filtered hybrid FTS (tsvector) + pgvector cosine retrieval.
   * Never exposes chunks from other workspaces, other boards, archived docs,
   * or another user's PRIVATE documents.
   */
  async searchKnowledge(
    actor: AuthenticatedActor,
    boardId: string,
    input: SearchKnowledgeInput,
  ): Promise<SearchKnowledgeResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:read",
    );

    const queryText = input.query.trim();
    const limit = Math.min(Math.max(input.limit ?? 5, 1), 20);
    const mode: RetrievalModeDto = input.mode ?? "hybrid";

    const [queryVector] = await this.embeddings.embedTexts([queryText]);
    const vecLiteral = toPgVectorLiteral(queryVector);

    const rows = await this.prisma.$queryRaw<RawSearchRow[]>`
      WITH q AS (
        SELECT plainto_tsquery('english', ${queryText}) AS tsq
      )
      SELECT
        dc."id" AS "chunkId",
        dc."documentId",
        d."title" AS "documentTitle",
        dc."documentVersion",
        dc."visibility",
        dc."headingPath",
        dc."anchor",
        dc."content",
        COALESCE(ts_rank_cd(dc."searchVector", q.tsq), 0)::double precision AS "ftsScore",
        CASE
          WHEN dc."embedding" IS NULL THEN 0::double precision
          ELSE (1 - (dc."embedding" <=> ${vecLiteral}::vector))::double precision
        END AS "vectorScore"
      FROM "DocumentChunk" dc
      INNER JOIN "Document" d ON d."id" = dc."documentId"
      CROSS JOIN q
      WHERE dc."workspaceId" = ${workspaceId}
        AND d."archivedAt" IS NULL
        AND (
          dc."boardId" = ${boardId}
          OR (dc."boardId" IS NULL AND dc."visibility" = 'WORKSPACE'::"DocumentVisibility")
        )
        AND (
          dc."visibility" <> 'PRIVATE'::"DocumentVisibility"
          OR dc."ownerUserId" = ${actor.id}
        )
        AND dc."embeddingModel" = ${this.embeddings.modelName}
      ORDER BY
        CASE
          WHEN ${mode} = 'keyword' THEN COALESCE(ts_rank_cd(dc."searchVector", q.tsq), 0)
          ELSE (1 - (dc."embedding" <=> ${vecLiteral}::vector))
        END DESC
      LIMIT 40
    `;

    const ranked = this.rankSearchRows(rows, mode, limit);

    return {
      boardId,
      query: queryText,
      mode,
      embeddingModel: this.embeddings.modelName,
      results: ranked,
    };
  }

  private rankSearchRows(
    rows: RawSearchRow[],
    mode: RetrievalModeDto,
    limit: number,
  ): DocumentCitationDto[] {
    if (rows.length === 0) return [];

    if (mode === "keyword") {
      return rows
        .filter((r) => r.ftsScore > 0)
        .sort((a, b) => b.ftsScore - a.ftsScore)
        .slice(0, limit)
        .map((r) => this.toDocumentCitation(r, r.ftsScore));
    }

    if (mode === "vector") {
      return rows
        .filter((r) => r.vectorScore >= MIN_VECTOR_SIMILARITY)
        .sort((a, b) => b.vectorScore - a.vectorScore)
        .slice(0, limit)
        .map((r) => this.toDocumentCitation(r, r.vectorScore));
    }

    // Hybrid mode: Reciprocal Rank Fusion over FTS and pgvector rankings
    const ftsSorted = rows
      .filter((r) => r.ftsScore > 0)
      .sort((a, b) => b.ftsScore - a.ftsScore);
    const vecSorted = rows
      .filter((r) => r.vectorScore >= MIN_VECTOR_SIMILARITY)
      .sort((a, b) => b.vectorScore - a.vectorScore);

    const ftsRankMap = new Map<string, number>();
    ftsSorted.forEach((r, idx) => ftsRankMap.set(r.chunkId, idx + 1));

    const vecRankMap = new Map<string, number>();
    vecSorted.forEach((r, idx) => vecRankMap.set(r.chunkId, idx + 1));

    const candidates = rows.filter(
      (r) => ftsRankMap.has(r.chunkId) || vecRankMap.has(r.chunkId),
    );

    const scored = candidates.map((r) => {
      const fRank = ftsRankMap.get(r.chunkId);
      const vRank = vecRankMap.get(r.chunkId);
      const rrf =
        (fRank ? 1 / (RRF_K + fRank) : 0) + (vRank ? 1 / (RRF_K + vRank) : 0);
      // Small bounded tie-breaker favoring stronger vector + keyword signals
      const score = Number(
        (rrf + r.vectorScore * 0.005 + Math.min(r.ftsScore, 1) * 0.005).toFixed(
          6,
        ),
      );
      return { row: r, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored
      .slice(0, limit)
      .map(({ row, score }) => this.toDocumentCitation(row, score));
  }

  private toDocumentCitation(
    row: RawSearchRow,
    score: number,
  ): DocumentCitationDto {
    return {
      id: `doc:${row.chunkId}`,
      kind: "document",
      documentId: row.documentId,
      documentTitle: row.documentTitle,
      documentVersion: row.documentVersion,
      visibility: fromPrismaVisibility(row.visibility),
      sectionHeading: row.headingPath,
      anchor: row.anchor,
      excerpt: makeExcerpt(row.content),
      score: Number(score.toFixed(6)),
      ftsScore: Number(row.ftsScore.toFixed(6)),
      vectorScore: Number(row.vectorScore.toFixed(6)),
      url: `#doc-${row.documentId}#${row.anchor}`,
    };
  }

  /**
   * Exact SQL facts engine for structured board-state questions (counts, status,
   * blocked tasks, dependencies, priorities, assignees). Never guesses from RAG.
   */
  private async queryBoardSqlFacts(
    boardId: string,
    question: string,
  ): Promise<{ answer: string; citations: TaskCitationDto[] }> {
    const board = await this.prisma.board.findUniqueOrThrow({
      where: { id: boardId },
      include: {
        columns: {
          orderBy: { position: "asc" },
          include: {
            tasks: {
              where: { archivedAt: null },
              orderBy: { position: "asc" },
              include: {
                dependencies: {
                  include: {
                    dependsOnTask: {
                      select: {
                        id: true,
                        taskKey: true,
                        title: true,
                        archivedAt: true,
                        column: { select: { category: true, name: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    const allTasks = board.columns.flatMap((col) =>
      col.tasks.map((task) => ({
        task,
        column: col,
        incompleteBlockers: task.dependencies.filter(
          (edge) =>
            edge.dependsOnTask.archivedAt === null &&
            edge.dependsOnTask.column.category !== WorkflowCategory.DONE,
        ),
      })),
    );

    const makeTaskCitation = (item: (typeof allTasks)[number]): TaskCitationDto => ({
      id: `task:${item.task.id}`,
      kind: "task",
      taskId: item.task.id,
      taskKey: item.task.taskKey,
      title: item.task.title,
      columnName: item.column.name,
      columnCategory: fromPrismaCategory(item.column.category),
      priority: fromPrismaPriority(item.task.priority),
      url: `#task-${item.task.id}`,
    });

    const q = question.toLowerCase();

    if (/\b(blocked|blocking|blocker|blockers|dependencies|dependency|depends on)\b/.test(q)) {
      const blocked = allTasks.filter((item) => item.incompleteBlockers.length > 0);
      if (blocked.length === 0) {
        return {
          answer: `There are currently 0 blocked tasks on "${board.name}" (${allTasks.length} active tasks total).`,
          citations: [],
        };
      }
      const lines = blocked.map((item) => {
        const blockerKeys = item.incompleteBlockers
          .map((b) => `${b.dependsOnTask.taskKey} (${b.dependsOnTask.column.name})`)
          .join(", ");
        return `- ${item.task.taskKey} "${item.task.title}" (${item.column.name}) is blocked by ${blockerKeys}`;
      });
      return {
        answer: `${blocked.length} of ${allTasks.length} tasks on "${board.name}" are currently blocked:\n${lines.join("\n")}`,
        citations: blocked.slice(0, 8).map(makeTaskCitation),
      };
    }

    if (/\b(assigned|assignee|claimed)\b/.test(q)) {
      const claimed = allTasks.filter((item) => Boolean(item.task.assigneeLabel));
      if (claimed.length === 0) {
        return {
          answer: `No tasks are currently assigned or claimed on "${board.name}".`,
          citations: [],
        };
      }
      const lines = claimed.map(
        (item) =>
          `- ${item.task.taskKey} "${item.task.title}" (${item.column.name}) — ${item.task.assigneeLabel}`,
      );
      return {
        answer: `${claimed.length} task(s) are currently assigned on "${board.name}":\n${lines.join("\n")}`,
        citations: claimed.slice(0, 8).map(makeTaskCitation),
      };
    }

    if (/\b(in review|review)\b/.test(q)) {
      const inReview = allTasks.filter(
        (item) => item.column.category === WorkflowCategory.REVIEW,
      );
      return {
        answer:
          inReview.length === 0
            ? `There are 0 tasks in Review on "${board.name}".`
            : `${inReview.length} task(s) are awaiting review on "${board.name}": ${inReview.map((i) => `${i.task.taskKey} "${i.task.title}"`).join(", ")}.`,
        citations: inReview.slice(0, 8).map(makeTaskCitation),
      };
    }

    if (/\b(in progress|doing)\b/.test(q)) {
      const inProgress = allTasks.filter(
        (item) => item.column.category === WorkflowCategory.IN_PROGRESS,
      );
      return {
        answer:
          inProgress.length === 0
            ? `There are 0 tasks currently in progress on "${board.name}".`
            : `${inProgress.length} task(s) are in progress on "${board.name}": ${inProgress.map((i) => `${i.task.taskKey} "${i.task.title}"`).join(", ")}.`,
        citations: inProgress.slice(0, 8).map(makeTaskCitation),
      };
    }

    if (/\b(urgent|high priority)\b/.test(q)) {
      const highPri = allTasks.filter(
        (item) =>
          item.task.priority === "URGENT" || item.task.priority === "HIGH",
      );
      return {
        answer:
          highPri.length === 0
            ? `There are 0 urgent or high-priority tasks on "${board.name}".`
            : `${highPri.length} high/urgent task(s) on "${board.name}": ${highPri.map((i) => `${i.task.taskKey} [${i.task.priority.toLowerCase()}] "${i.task.title}" (${i.column.name})`).join("; ")}.`,
        citations: highPri.slice(0, 8).map(makeTaskCitation),
      };
    }

    // Default exact board status / counts summary
    const colSummary = board.columns
      .map((col) => `${col.name}: ${col.tasks.length}`)
      .join(" · ");
    const doneCount = allTasks.filter(
      (i) => i.column.category === WorkflowCategory.DONE,
    ).length;
    const blockedCount = allTasks.filter(
      (i) => i.incompleteBlockers.length > 0,
    ).length;

    return {
      answer: `"${board.name}" currently has ${allTasks.length} active task(s) (${doneCount} done, ${blockedCount} blocked). Breakdown — ${colSummary}.`,
      citations: allTasks.slice(0, 6).map(makeTaskCitation),
    };
  }

  /**
   * Ask this board: routes structured status/count/dependency questions to
   * exact SQL queries and rationale/specification questions to hybrid RAG,
   * returning server-constructed citations and strict abstention when
   * grounded evidence is absent.
   */
  async askBoard(
    actor: AuthenticatedActor,
    boardId: string,
    input: AskBoardInput,
  ): Promise<AskBoardResponse> {
    const { workspaceId } = await this.policy.requireBoardAccess(
      actor,
      boardId,
      "board:read",
    );

    const startedAt = Date.now();
    const question = input.question.trim();
    const route = classifyQuestionRoute(question);

    let sqlResult: { answer: string; citations: TaskCitationDto[] } | null =
      null;
    let ragHits: DocumentCitationDto[] = [];

    if (route === "sql" || route === "hybrid") {
      sqlResult = await this.queryBoardSqlFacts(boardId, question);
    }

    if (route === "rag" || route === "hybrid") {
      const search = await this.searchKnowledge(actor, boardId, {
        query: question,
        limit: input.limit ?? 4,
        mode: "hybrid",
      });
      ragHits = search.results;
    }

    let abstained = false;
    let answer = "";
    let providerName = "sql";
    let modelName = "postgres-exact-sql";
    let inputTokens = 0;
    let outputTokens = 0;
    let estimatedCostUsd = 0;
    const citations: KnowledgeCitationDto[] = [];

    if (route === "sql" && sqlResult) {
      answer = sqlResult.answer;
      citations.push(...sqlResult.citations);
    } else if (ragHits.length === 0) {
      if (route === "hybrid" && sqlResult) {
        answer = `${sqlResult.answer}\n\nNo matching documentation chunks were found on this board to explain the background rationale.`;
        citations.push(...sqlResult.citations);
      } else {
        abstained = true;
        providerName = this.embeddings.providerName;
        modelName = this.embeddings.modelName;
        answer =
          "I could not find grounded evidence in this board's indexed project documents to answer that question. Upload or link the relevant specification or ADR in Knowledge docs, or ask about current board tasks.";
      }
    } else {
      // Grounded RAG answer (uses live LLM when configured, or deterministic grounded synthesis in stub mode)
      if (this.aiProvider.providerName === "openai") {
        const contextBlock = ragHits
          .map(
            (hit, i) =>
              `[${i + 1}] Document: ${hit.documentTitle} (v${hit.documentVersion}) | Section: ${hit.sectionHeading}\n${hit.excerpt}`,
          )
          .join("\n\n");
        const completion = await this.aiProvider.generateStructured({
          operation: "ask_board",
          promptVersion: ASK_PROMPT_VERSION,
          systemPrompt:
            "Answer the user's question strictly using ONLY the numbered project document excerpts provided. Cite sources inline as [1], [2]. If the excerpts do not contain enough evidence to answer, set abstained=true and say so without guessing.",
          userPrompt: `Question: ${question}\n\nGrounded excerpts:\n${contextBlock}`,
          schema: groundedAnswerSchema,
          maxOutputTokens: 600,
          timeoutMs: 20_000,
          maxRetries: 1,
        });
        abstained = completion.data.abstained;
        answer = completion.data.answer;
        providerName = completion.provider;
        modelName = completion.model;
        inputTokens = completion.inputTokens;
        outputTokens = completion.outputTokens;
        estimatedCostUsd = completion.estimatedCostUsd;
      } else {
        providerName = this.embeddings.providerName;
        modelName = this.embeddings.modelName;
        const summaryLines = ragHits.slice(0, 3).map(
          (hit, idx) =>
            `[${idx + 1}] ${hit.documentTitle} (${hit.sectionHeading}): ${hit.excerpt}`,
        );
        const ragText = `Based on the board's indexed documentation:\n${summaryLines.join("\n")}`;
        answer =
          route === "hybrid" && sqlResult
            ? `${sqlResult.answer}\n\n${ragText}`
            : ragText;
      }

      if (sqlResult) {
        citations.push(...sqlResult.citations);
      }
      if (!abstained) {
        citations.push(...ragHits);
      }
    }

    const latencyMs = Math.max(1, Date.now() - startedAt);

    await this.prisma.aiRun
      .create({
        data: {
          workspaceId,
          boardId,
          actorUserId: actor.id,
          operation: "ask_board",
          provider: providerName,
          model: modelName,
          promptVersion: ASK_PROMPT_VERSION,
          status: abstained ? "abstained" : "succeeded",
          latencyMs,
          inputTokens,
          outputTokens,
          estimatedCostUsd,
          metrics: {
            route,
            abstained,
            citationCount: citations.length,
            ragHitCount: ragHits.length,
          } as Prisma.InputJsonValue,
        },
      })
      .catch(() => undefined);

    return {
      boardId,
      question,
      route,
      abstained,
      answer,
      citations,
      usage: {
        provider: providerName,
        model: modelName,
        promptVersion: ASK_PROMPT_VERSION,
        latencyMs,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        attempts: 1,
      },
    };
  }
}
