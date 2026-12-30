import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  computeBriefCoverage,
  detectPossibleDuplicates,
  MAX_BRIEF_MARKDOWN_CHARS,
  parseMarkdownBrief,
  validateBriefDraft,
} from "../../shared/brief-validation";
import type { DraftTaskProposal } from "../../shared/contracts";

function makeDraft(
  overrides: Partial<DraftTaskProposal> & { draftId: string; title: string },
): DraftTaskProposal {
  return {
    description: "",
    columnCategory: "todo",
    subtasks: [],
    acceptanceCriteria: [],
    sourceIds: [],
    dependsOn: [],
    inferred: false,
    possibleDuplicateOf: null,
    ...overrides,
  };
}

describe("Phase 3 brief parsing, dependency validation, coverage and duplicate detection", () => {
  test("parses fixtures/companylens-brief.md into stable heading sourceIds", () => {
    const briefPath = path.resolve(
      process.cwd(),
      "fixtures",
      "companylens-brief.md",
    );
    const markdown = fs.readFileSync(briefPath, "utf8");
    const parsed = parseMarkdownBrief(markdown);

    expect(parsed.suggestedBoardName).toBe("CompanyLens");
    expect(parsed.sections.map((s) => s.sourceId)).toEqual([
      "sec-1-company-identity",
      "sec-2-company-profile",
      "sec-3-filing-timeline",
      "sec-4-architecture-decision",
    ]);
    expect(parsed.sections[0].content).toContain("leading zeros");
    expect(parsed.sections[2].content).toContain("proposed strike-off");
  });

  test("ignores markdown headings inside fenced code blocks and enforces size limit", () => {
    const markdown = [
      "# Spec",
      "## Real section",
      "Body text.",
      "```md",
      "## Not a heading",
      "```",
      "## Second section",
      "More details.",
    ].join("\n");

    const parsed = parseMarkdownBrief(markdown);
    expect(parsed.sections.map((s) => s.heading)).toEqual([
      "Real section",
      "Second section",
    ]);

    expect(() =>
      parseMarkdownBrief("a".repeat(MAX_BRIEF_MARKDOWN_CHARS + 1)),
    ).toThrow(/maximum allowed length/i);
  });

  test("returns deterministic topological order for valid DAG and flags unknown dependency after card removal", () => {
    const sections = [
      { sourceId: "sec-1-a", heading: "A", level: 2, content: "A", order: 0 },
      { sourceId: "sec-2-b", heading: "B", level: 2, content: "B", order: 1 },
      { sourceId: "sec-3-c", heading: "C", level: 2, content: "C", order: 2 },
    ];
    const tasks = [
      makeDraft({
        draftId: "d-3",
        title: "Filing timeline",
        sourceIds: ["sec-3-c"],
        dependsOn: ["d-2"],
      }),
      makeDraft({
        draftId: "d-1",
        title: "Company identity",
        sourceIds: ["sec-1-a"],
      }),
      makeDraft({
        draftId: "d-2",
        title: "Company profile",
        sourceIds: ["sec-2-b"],
        dependsOn: ["d-1"],
      }),
    ];

    const valid = validateBriefDraft(tasks, sections);
    expect(valid.valid).toBe(true);
    expect(valid.issues).toHaveLength(0);
    expect(valid.topologicalOrder).toEqual(["d-1", "d-2", "d-3"]);

    // Removing prerequisite d-2 leaves d-3 with an unknown dependency
    const afterRemoval = validateBriefDraft(
      tasks.filter((t) => t.draftId !== "d-2"),
      sections,
    );
    expect(afterRemoval.valid).toBe(false);
    expect(afterRemoval.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: "unknown_dependency",
          draftId: "d-3",
          targetId: "d-2",
        }),
      ]),
    );
  });

  test("rejects dependency cycles, self-dependencies, and duplicate draftIds", () => {
    const cyclic = [
      makeDraft({ draftId: "a", title: "Task A", dependsOn: ["c"] }),
      makeDraft({ draftId: "b", title: "Task B", dependsOn: ["a"] }),
      makeDraft({ draftId: "c", title: "Task C", dependsOn: ["b"] }),
    ];
    const cycleResult = validateBriefDraft(cyclic, []);
    expect(cycleResult.valid).toBe(false);
    expect(
      cycleResult.issues.some((i) => i.code === "dependency_cycle"),
    ).toBe(true);

    const selfAndDup = [
      makeDraft({ draftId: "x", title: "Task X", dependsOn: ["x"] }),
      makeDraft({ draftId: "x", title: "Duplicate X" }),
    ];
    const dupResult = validateBriefDraft(selfAndDup, []);
    expect(dupResult.valid).toBe(false);
    expect(
      dupResult.issues.some((i) => i.code === "self_dependency"),
    ).toBe(true);
    expect(
      dupResult.issues.some((i) => i.code === "duplicate_draft_id"),
    ).toBe(true);
  });

  test("computes section coverage, inferred task count, and duplicate flags", () => {
    const sections = [
      { sourceId: "sec-1-search", heading: "Search", level: 2, content: "Search", order: 0 },
      { sourceId: "sec-2-profile", heading: "Profile", level: 2, content: "Profile", order: 1 },
    ];
    const rawTasks = [
      makeDraft({
        draftId: "d-1",
        title: "Implement company profile lookup",
        sourceIds: ["sec-2-profile"],
      }),
      makeDraft({
        draftId: "d-2",
        title: "Add company profile lookup screen",
        sourceIds: [],
        inferred: true,
      }),
    ];

    const withDups = detectPossibleDuplicates(rawTasks);
    expect(withDups[0].possibleDuplicateOf).toBeNull();
    expect(withDups[1].possibleDuplicateOf).toBe("d-1");

    const coverage = computeBriefCoverage(withDups, sections);
    expect(coverage.totalSections).toBe(2);
    expect(coverage.coveredSectionIds).toEqual(["sec-2-profile"]);
    expect(coverage.uncoveredSectionIds).toEqual(["sec-1-search"]);
    expect(coverage.coverageRatio).toBe(0.5);
    expect(coverage.inferredTaskCount).toBe(1);
    expect(coverage.duplicateFlagCount).toBe(1);
  });
});
