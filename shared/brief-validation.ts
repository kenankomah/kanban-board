import type {
  BriefCoverageMetrics,
  BriefSection,
  BriefValidationResult,
  DraftTaskProposal,
  DraftValidationIssue,
} from "./contracts";

export const MAX_BRIEF_MARKDOWN_CHARS = 50_000;

function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "section";
}

export interface ParsedBrief {
  suggestedBoardName: string;
  sections: BriefSection[];
}

/**
 * Deterministic Markdown heading parser.
 * Splits a brief into stable source sections while ignoring headings inside
 * fenced code blocks.
 */
export function parseMarkdownBrief(markdown: string): ParsedBrief {
  const normalized = markdown.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return { suggestedBoardName: "Imported brief", sections: [] };
  }
  if (normalized.length > MAX_BRIEF_MARKDOWN_CHARS) {
    throw new Error(
      `Brief exceeds maximum allowed length of ${MAX_BRIEF_MARKDOWN_CHARS.toLocaleString()} characters.`,
    );
  }

  const lines = normalized.split("\n");
  let inFence = false;
  let suggestedBoardName = "Imported brief";
  let foundH1 = false;

  const rawSections: Array<{
    heading: string;
    level: number;
    lines: string[];
  }> = [];

  let current: { heading: string; level: number; lines: string[] } | null =
    null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(`{3,}|~{3,})/.test(trimmed)) {
      inFence = !inFence;
      if (current) {
        current.lines.push(line);
      } else {
        current = { heading: "Overview", level: 2, lines: [line] };
      }
      continue;
    }

    if (!inFence) {
      const headingMatch = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const headingText = headingMatch[2].trim();
        if (level === 1 && !foundH1) {
          suggestedBoardName = headingText.slice(0, 120) || "Imported brief";
          foundH1 = true;
          // Flush any preamble before H1 if non-empty
          if (current && current.lines.join("\n").trim()) {
            rawSections.push(current);
          }
          current = { heading: headingText, level: 1, lines: [] };
          continue;
        }
        if (current) {
          rawSections.push(current);
        }
        current = { heading: headingText, level, lines: [] };
        continue;
      }
    }

    if (!current) {
      current = { heading: "Overview", level: 2, lines: [line] };
    } else {
      current.lines.push(line);
    }
  }

  if (current) {
    rawSections.push(current);
  }

  const nonEmpty = rawSections
    .map((sec) => ({
      heading: sec.heading,
      level: sec.level,
      content: sec.lines.join("\n").trim(),
    }))
    .filter((sec) => sec.content.length > 0);

  // If the brief only contained headings with no body paragraphs, fall back to
  // keeping non-H1 headings as sections so the user still gets structured drafts.
  const finalSections =
    nonEmpty.length > 0
      ? nonEmpty
      : rawSections
          .filter((sec) => !(sec.level === 1 && sec.heading === suggestedBoardName))
          .map((sec) => ({
            heading: sec.heading,
            level: sec.level,
            content: sec.heading,
          }));

  const sections: BriefSection[] = finalSections.map((sec, idx) => ({
    sourceId: `sec-${idx + 1}-${slugifyHeading(sec.heading)}`,
    heading: sec.heading,
    level: sec.level,
    content: sec.content,
    order: idx,
  }));

  return { suggestedBoardName, sections };
}

/**
 * Authoritative structural validator for draft brief proposals.
 * Enforces unique draftIds, rejects self/unknown dependencies, detects cycles
 * with explicit cycle paths, and returns a deterministic topological order.
 */
export function validateBriefDraft(
  tasks: DraftTaskProposal[],
  sections: BriefSection[],
): BriefValidationResult {
  const issues: DraftValidationIssue[] = [];
  const validSourceIds = new Set(sections.map((s) => s.sourceId));

  // 1. Unique draft IDs
  const seenDraftIds = new Set<string>();
  const duplicateDraftIds = new Set<string>();
  for (const task of tasks) {
    if (seenDraftIds.has(task.draftId)) {
      duplicateDraftIds.add(task.draftId);
      issues.push({
        code: "duplicate_draft_id",
        draftId: task.draftId,
        message: `Duplicate draftId "${task.draftId}". Each draft task must have a unique identifier.`,
      });
    } else {
      seenDraftIds.add(task.draftId);
    }
  }

  // 2. Source grounding & dependency target checks
  for (const task of tasks) {
    for (const sourceId of task.sourceIds) {
      if (validSourceIds.size > 0 && !validSourceIds.has(sourceId)) {
        issues.push({
          code: "unknown_source_id",
          draftId: task.draftId,
          targetId: sourceId,
          message: `Task "${task.title}" references unknown brief section "${sourceId}".`,
        });
      }
    }

    for (const depId of task.dependsOn) {
      if (depId === task.draftId) {
        issues.push({
          code: "self_dependency",
          draftId: task.draftId,
          targetId: depId,
          message: `Task "${task.title}" (${task.draftId}) cannot depend on itself.`,
        });
      } else if (!seenDraftIds.has(depId)) {
        issues.push({
          code: "unknown_dependency",
          draftId: task.draftId,
          targetId: depId,
          message: `Task "${task.title}" (${task.draftId}) depends on missing task "${depId}".`,
        });
      }
    }
  }

  // 3. Cycle detection + topological sort (Kahn's algorithm)
  const uniqueTasks = tasks.filter(
    (task, idx) =>
      tasks.findIndex((other) => other.draftId === task.draftId) === idx,
  );
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  const depsByTask = new Map<string, string[]>();

  for (const task of uniqueTasks) {
    inDegree.set(task.draftId, 0);
    dependents.set(task.draftId, []);
    depsByTask.set(task.draftId, []);
  }

  for (const task of uniqueTasks) {
    const validUniqueDeps = Array.from(
      new Set(
        task.dependsOn.filter(
          (depId) => depId !== task.draftId && seenDraftIds.has(depId),
        ),
      ),
    );
    depsByTask.set(task.draftId, validUniqueDeps);
    inDegree.set(task.draftId, validUniqueDeps.length);
    for (const depId of validUniqueDeps) {
      dependents.get(depId)?.push(task.draftId);
    }
  }

  const queue: string[] = [];
  for (const task of uniqueTasks) {
    if ((inDegree.get(task.draftId) ?? 0) === 0) {
      queue.push(task.draftId);
    }
  }

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);
    for (const next of dependents.get(current) ?? []) {
      const remaining = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) {
        queue.push(next);
      }
    }
  }

  if (topologicalOrder.length < uniqueTasks.length) {
    // Extract deterministic cycle paths among remaining nodes
    const unresolved = new Set(
      uniqueTasks
        .map((t) => t.draftId)
        .filter((id) => !topologicalOrder.includes(id)),
    );
    const visited = new Set<string>();
    const reportedCycles = new Set<string>();

    const traceCycle = (start: string) => {
      const stack: string[] = [];
      const inStack = new Map<string, number>();

      const dfs = (node: string) => {
        inStack.set(node, stack.length);
        stack.push(node);
        visited.add(node);

        for (const dep of depsByTask.get(node) ?? []) {
          if (!unresolved.has(dep)) continue;
          const cycleStart = inStack.get(dep);
          if (cycleStart !== undefined) {
            const cyclePath = [...stack.slice(cycleStart), dep];
            const signature = [...cyclePath.slice(0, -1)].sort().join("|");
            if (!reportedCycles.has(signature)) {
              reportedCycles.add(signature);
              issues.push({
                code: "dependency_cycle",
                draftId: node,
                targetId: dep,
                cycle: cyclePath,
                message: `Dependency cycle detected: ${cyclePath.join(" → ")}.`,
              });
            }
          } else if (!visited.has(dep)) {
            dfs(dep);
          }
        }

        stack.pop();
        inStack.delete(node);
      };

      dfs(start);
    };

    for (const id of unresolved) {
      if (!visited.has(id)) {
        traceCycle(id);
      }
    }
  }

  const blockingCodes = new Set<DraftValidationIssue["code"]>([
    "duplicate_draft_id",
    "self_dependency",
    "unknown_dependency",
    "dependency_cycle",
  ]);
  const hasBlockingIssues = issues.some((issue) =>
    blockingCodes.has(issue.code),
  );

  return {
    valid: !hasBlockingIssues && duplicateDraftIds.size === 0,
    issues,
    topologicalOrder,
  };
}

export function computeBriefCoverage(
  tasks: DraftTaskProposal[],
  sections: BriefSection[],
): BriefCoverageMetrics {
  const sectionIds = sections.map((s) => s.sourceId);
  const validSet = new Set(sectionIds);
  const covered = new Set<string>();

  for (const task of tasks) {
    if (task.inferred) continue;
    for (const sourceId of task.sourceIds) {
      if (validSet.has(sourceId)) {
        covered.add(sourceId);
      }
    }
  }

  const coveredSectionIds = sectionIds.filter((id) => covered.has(id));
  const uncoveredSectionIds = sectionIds.filter((id) => !covered.has(id));
  const totalSections = sectionIds.length;
  const coverageRatio =
    totalSections === 0
      ? 1
      : Number((coveredSectionIds.length / totalSections).toFixed(4));

  return {
    totalSections,
    coveredSectionIds,
    uncoveredSectionIds,
    coverageRatio,
    totalDraftTasks: tasks.length,
    inferredTaskCount: tasks.filter((t) => t.inferred).length,
    duplicateFlagCount: tasks.filter((t) => Boolean(t.possibleDuplicateOf))
      .length,
  };
}

function tokenizeTitle(title: string): Set<string> {
  const stopWords = new Set([
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "into",
    "using",
    "build",
    "create",
    "implement",
    "add",
  ]);
  const words = title
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const word of a) {
    if (b.has(word)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function detectPossibleDuplicates(
  tasks: DraftTaskProposal[],
  existingTasks: Array<{ key: string; title: string }> = [],
  threshold = 0.65,
): DraftTaskProposal[] {
  const existingTokens = existingTasks.map((t) => ({
    key: t.key,
    tokens: tokenizeTitle(t.title),
  }));
  const seenDraftTokens: Array<{ draftId: string; tokens: Set<string> }> = [];

  return tasks.map((task) => {
    const tokens = tokenizeTitle(task.title);
    let duplicateRef = task.possibleDuplicateOf;

    if (!duplicateRef) {
      for (const existing of existingTokens) {
        if (jaccardSimilarity(tokens, existing.tokens) >= threshold) {
          duplicateRef = existing.key;
          break;
        }
      }
    }

    if (!duplicateRef) {
      for (const prior of seenDraftTokens) {
        if (jaccardSimilarity(tokens, prior.tokens) >= threshold) {
          duplicateRef = prior.draftId;
          break;
        }
      }
    }

    seenDraftTokens.push({ draftId: task.draftId, tokens });
    return {
      ...task,
      possibleDuplicateOf: duplicateRef ?? null,
    };
  });
}
