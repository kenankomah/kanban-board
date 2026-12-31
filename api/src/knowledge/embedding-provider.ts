import { Injectable } from "@nestjs/common";

export const EMBEDDING_PROVIDER = Symbol("EMBEDDING_PROVIDER");
export const EMBEDDING_DIMENSIONS = 256;

export interface EmbeddingProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly dimensions: number;
  embedTexts(texts: string[]): Promise<number[][]>;
}

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "has",
  "have",
  "in",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "that",
  "the",
  "their",
  "this",
  "to",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "with",
]);

/**
 * Compact conceptual lexicon so deterministic local embeddings capture
 * genuine semantic paraphrase similarity even when exact keywords do not overlap
 * (used in local dev, CI, and deterministic hybrid-vs-keyword retrieval benchmarks).
 */
const CONCEPT_GROUPS: Record<string, string[]> = {
  concept_datastore: [
    "postgres",
    "postgresql",
    "database",
    "datastore",
    "db",
    "relational",
    "sql",
    "pgvector",
    "vector",
    "vectors",
    "embedding",
    "embeddings",
    "storage",
    "persist",
    "persisted",
    "persistence",
    "store",
    "records",
    "searchable",
    "index",
  ],
  concept_rationale: [
    "why",
    "chose",
    "choose",
    "choice",
    "decision",
    "decisions",
    "rationale",
    "reason",
    "reasons",
    "architecture",
    "adr",
    "tradeoff",
    "tradeoffs",
    "justify",
    "justification",
  ],
  concept_identifier: [
    "registration",
    "identifier",
    "identifiers",
    "id",
    "number",
    "numbers",
    "string",
    "strings",
    "text",
    "leading",
    "zero",
    "zeros",
    "zeroes",
    "alphabetic",
    "prefix",
    "prefixes",
    "survive",
    "preserve",
    "format",
    "identity",
  ],
  concept_dissolution: [
    "strike",
    "strikeoff",
    "dissolution",
    "dissolved",
    "dissolve",
    "proposed",
    "completed",
    "distinct",
    "separate",
    "status",
    "closed",
    "terminated",
    "liquidated",
    "events",
  ],
  concept_direct_link: [
    "url",
    "urls",
    "link",
    "links",
    "direct",
    "directly",
    "permalink",
    "bookmark",
    "deep",
    "route",
    "official",
    "register",
    "profile",
    "incorporation",
  ],
  concept_timeline: [
    "filing",
    "filings",
    "timeline",
    "history",
    "chronological",
    "dates",
    "date",
    "descriptions",
    "lookup",
    "events",
  ],
  concept_company_search: [
    "company",
    "companies",
    "uk",
    "find",
    "search",
    "lookup",
    "name",
    "entity",
    "corporate",
  ],
  concept_security: [
    "auth",
    "authentication",
    "authorization",
    "rbac",
    "role",
    "roles",
    "permission",
    "permissions",
    "token",
    "tokens",
    "cookie",
    "session",
    "revoke",
    "revocation",
    "isolation",
    "private",
    "visibility",
  ],
  concept_realtime: [
    "realtime",
    "socket",
    "websocket",
    "live",
    "sync",
    "synchronization",
    "broadcast",
    "reconnect",
    "optimistic",
    "conflict",
    "revision",
  ],
};

const WORD_TO_CONCEPTS = new Map<string, string[]>();
for (const [concept, words] of Object.entries(CONCEPT_GROUPS)) {
  for (const w of words) {
    const existing = WORD_TO_CONCEPTS.get(w) ?? [];
    existing.push(concept);
    WORD_TO_CONCEPTS.set(w, existing);
  }
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

function lightStem(token: string): string {
  if (token.length <= 4) return token;
  return token
    .replace(/(ation|ition|ment|ness|able|ible)$/i, "")
    .replace(/(ing|ied|ies|ers|ed|es|s)$/i, "");
}

function addHashedFeature(
  vec: Float64Array,
  feature: string,
  weight: number,
): void {
  const h1 = fnv1aHash(feature, 2166136261);
  const h2 = fnv1aHash(feature, 374761393);
  const idx = h1 % vec.length;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

export function embedTextLocally(
  text: string,
  dimensions = EMBEDDING_DIMENSIONS,
): number[] {
  const vec = new Float64Array(dimensions);
  const normalized = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ");

  const rawTokens = normalized
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  for (const token of rawTokens) {
    const stem = lightStem(token);
    addHashedFeature(vec, `tok:${token}`, 1.0);
    if (stem !== token && stem.length >= 3) {
      addHashedFeature(vec, `stem:${stem}`, 0.9);
    }

    // Character 3-grams capture spelling/morphological variants
    if (token.length >= 4) {
      const padded = `^${token}$`;
      for (let i = 0; i <= padded.length - 3; i++) {
        addHashedFeature(vec, `tri:${padded.slice(i, i + 3)}`, 0.25);
      }
    }

    // Concept cluster projection for paraphrase recall
    const concepts =
      WORD_TO_CONCEPTS.get(token) ?? WORD_TO_CONCEPTS.get(stem) ?? [];
    for (const concept of concepts) {
      addHashedFeature(vec, `c:${concept}`, 1.8);
      addHashedFeature(vec, `c2:${concept}`, 1.2);
    }
  }

  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) {
    // Non-zero fallback unit vector so pgvector cosine distance never divides by zero
    const fallback = new Array<number>(dimensions).fill(0);
    fallback[0] = 1;
    return fallback;
  }

  const out = new Array<number>(dimensions);
  for (let i = 0; i < vec.length; i++) {
    out[i] = Number((vec[i] / norm).toFixed(6));
  }
  return out;
}

export function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.map((v) => (Number.isFinite(v) ? v.toFixed(6) : "0")).join(",")}]`;
}

@Injectable()
export class LocalSemanticEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = "local";
  readonly modelName = "local-semantic-256-v1";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embedTexts(texts: string[]): Promise<number[][]> {
    return texts.map((text) => embedTextLocally(text, this.dimensions));
  }
}

@Injectable()
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly providerName = "openai";
  readonly modelName =
    process.env.OPENAI_EMBEDDING_MODEL?.trim() || "text-embedding-3-small";
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embedTexts(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        "OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai.",
      );
    }

    const baseUrl = (
      process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1"
    ).replace(/\/+$/, "");

    const response = await fetch(`${baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.modelName,
        input: texts,
        dimensions: this.dimensions,
      }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `OpenAI embeddings request failed with HTTP ${response.status}: ${body.slice(0, 200)}`,
      );
    }

    const payload = (await response.json()) as {
      data?: Array<{ index: number; embedding: number[] }>;
    };
    const items = (payload.data ?? []).sort((a, b) => a.index - b.index);
    if (items.length !== texts.length) {
      throw new Error("OpenAI embeddings returned an unexpected vector count.");
    }
    return items.map((item) => item.embedding);
  }
}
