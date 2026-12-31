import type {
  DiffCriterionAssessmentDto,
  GitHubDiffFileInput,
} from "./contracts";

const MAX_ANALYZED_FILES = 12;
const MAX_PATCH_CHARS_BUDGET = 24_000;

const OMITTED_FILE_PATTERNS: RegExp[] = [
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$/i,
  /\.(min\.js|min\.css|map|png|jpe?g|gif|webp|ico|svg|pdf|zip|woff2?)$/i,
  /(^|\/)(dist|build|\.next|node_modules)\//i,
];

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "must",
  "should",
  "when",
  "are",
  "not",
  "all",
  "any",
  "can",
  "has",
  "have",
  "been",
  "only",
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Extracts explicit board-scoped task keys (e.g. PL-1, PL2-4, CL-42) from PR titles,
 * branch names, PR bodies, commit messages, or check titles.
 * Accepts either a single prefix or multiple prefixes (e.g. current + historical prefixes).
 */
export function extractTaskKeys(
  texts: Array<string | null | undefined>,
  keyPrefix: string | readonly string[],
): string[] {
  const rawPrefixes = Array.isArray(keyPrefix) ? keyPrefix : [keyPrefix];
  const prefixes = Array.from(
    new Set(
      rawPrefixes
        .map((p) => p.trim().toUpperCase())
        .filter((p) => p.length > 0),
    ),
  );
  if (prefixes.length === 0) return [];

  prefixes.sort((a, b) => b.length - a.length);

  const found = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const prefix of prefixes) {
      const pattern = new RegExp(
        `(?<![A-Z0-9])${escapeRegex(prefix)}-(\\d+)\\b`,
        "gi",
      );
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        const num = Number.parseInt(match[1], 10);
        if (Number.isFinite(num) && num > 0) {
          found.add(`${prefix}-${num}`);
        }
      }
    }
  }
  return Array.from(found);
}

function tokenizeForMatching(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

export type DiffSummaryResult = {
  summary: string;
  criteriaChecklist: DiffCriterionAssessmentDto[];
  analyzedFiles: string[];
  omittedFiles: string[];
  omissionReason: string | null;
};

/**
 * Deterministically summarizes a PR diff against a task's acceptance criteria
 * with strict file/byte caps, explicit commit SHA attribution, and transparent
 * omitted-file disclosure.
 */
export function summarizeDiffAgainstCriteria(params: {
  prNumber: number;
  commitSha: string;
  taskKey: string;
  taskTitle: string;
  acceptanceCriteria: string[];
  files: GitHubDiffFileInput[];
}): DiffSummaryResult {
  const analyzed: GitHubDiffFileInput[] = [];
  const omittedFiles: string[] = [];
  const omissionReasons = new Set<string>();
  let budgetUsed = 0;

  for (const file of params.files) {
    const filename = file.filename.trim();
    if (!filename) continue;
    const isFilteredAsset = OMITTED_FILE_PATTERNS.some((re) =>
      re.test(filename),
    );
    if (isFilteredAsset) {
      omittedFiles.push(filename);
      omissionReasons.add("lockfile/generated/binary filter");
      continue;
    }
    const patchLen = (file.patch ?? "").length;
    if (
      analyzed.length >= MAX_ANALYZED_FILES ||
      budgetUsed + patchLen > MAX_PATCH_CHARS_BUDGET
    ) {
      omittedFiles.push(filename);
      omissionReasons.add(
        `diff budget cap (${MAX_ANALYZED_FILES} files / ${MAX_PATCH_CHARS_BUDGET} chars)`,
      );
      continue;
    }
    analyzed.push(file);
    budgetUsed += patchLen;
  }

  const corpusTokens = new Set<string>();
  let hasTestFiles = false;
  let totalAdditions = 0;
  let totalDeletions = 0;

  for (const file of analyzed) {
    totalAdditions += file.additions ?? 0;
    totalDeletions += file.deletions ?? 0;
    if (/(test|spec)\./i.test(file.filename)) {
      hasTestFiles = true;
    }
    for (const token of tokenizeForMatching(file.filename)) {
      corpusTokens.add(token);
    }
    for (const token of tokenizeForMatching(file.patch ?? "")) {
      corpusTokens.add(token);
    }
  }

  const criteriaChecklist: DiffCriterionAssessmentDto[] =
    params.acceptanceCriteria.map((criterion) => {
      const tokens = tokenizeForMatching(criterion);
      const matchedTokens = tokens.filter((t) => corpusTokens.has(t));
      const mentionsTests = /\b(test|spec|verify|verified|coverage)\b/i.test(
        criterion,
      );
      const overlap =
        tokens.length > 0 ? matchedTokens.length / tokens.length : 0;

      let status: "addressed" | "partial" | "unverified";
      if (
        overlap >= 0.45 ||
        (mentionsTests && hasTestFiles && overlap >= 0.2)
      ) {
        status = "addressed";
      } else if (overlap >= 0.2 || (mentionsTests && hasTestFiles)) {
        status = "partial";
      } else {
        status = "unverified";
      }

      const evidence =
        matchedTokens.length > 0
          ? `Matched diff tokens: ${matchedTokens.slice(0, 5).join(", ")}${mentionsTests && hasTestFiles ? " (+ test files touched)" : ""}`
          : mentionsTests && hasTestFiles
            ? "Test files modified in diff"
            : "No direct evidence found in analyzed diff hunks";

      return { criterion, status, evidence };
    });

  const shortSha = params.commitSha.slice(0, 12);
  const omissionReason =
    omittedFiles.length > 0
      ? `Omitted ${omittedFiles.length} ${omittedFiles.length === 1 ? "file" : "files"} due to ${Array.from(omissionReasons).join(" and ")}.`
      : null;

  const addressedCount = criteriaChecklist.filter(
    (c) => c.status === "addressed",
  ).length;
  const lines: string[] = [
    `PR #${params.prNumber} diff summary for ${params.taskKey} (${params.taskTitle}) at commit ${shortSha}:`,
    `• Analyzed ${analyzed.length} of ${params.files.length} changed ${params.files.length === 1 ? "file" : "files"} (+${totalAdditions}/-${totalDeletions}).`,
  ];

  if (criteriaChecklist.length > 0) {
    lines.push(
      `• Acceptance criteria check: ${addressedCount}/${criteriaChecklist.length} addressed in analyzed diff.`,
    );
  } else {
    lines.push("• Task has no explicit acceptance criteria defined yet.");
  }

  if (omissionReason) {
    lines.push(
      `• Disclosure: ${omissionReason} Skipped: ${omittedFiles.slice(0, 8).join(", ")}${omittedFiles.length > 8 ? ", ..." : ""}.`,
    );
  }

  return {
    summary: lines.join("\n"),
    criteriaChecklist,
    analyzedFiles: analyzed.map((f) => f.filename),
    omittedFiles,
    omissionReason,
  };
}
