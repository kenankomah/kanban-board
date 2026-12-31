import { describe, expect, it } from "vitest";
import {
  extractTaskKeys,
  summarizeDiffAgainstCriteria,
} from "../../shared/github-utils";

describe("Phase 9 — GitHub task key extraction & diff summarization", () => {
  it("extracts explicit board-scoped task keys cleanly and deduplicates matches", () => {
    const keys = extractTaskKeys(
      [
        "feat(auth): implement session timeout (PL-12)",
        "feat/pl-12-and-PL-4-refresh",
        "Also touches OTHER-99 and XPL-12 which should not match",
        "Repeat PL-12 and PL-0 (invalid zero)",
      ],
      "PL",
    );

    expect(keys).toEqual(["PL-12", "PL-4"]);
  });

  it("summarizes diff against acceptance criteria with commit SHA and omitted lockfile/asset disclosure", () => {
    const result = summarizeDiffAgainstCriteria({
      prNumber: 42,
      commitSha: "abcdef1234567890abcdef1234567890abcdef12",
      taskKey: "CL-7",
      taskTitle: "Add webhook signature verification",
      acceptanceCriteria: [
        "Verify raw-body HMAC signature using timingSafeEqual",
        "Add unit test coverage for invalid signatures",
        "Deploy multi-region Kubernetes ingress",
      ],
      files: [
        {
          filename: "api/src/github/webhook.ts",
          additions: 45,
          deletions: 2,
          patch:
            "+ export function verifySignature(rawBody: Buffer) { return timingSafeEqual(hmac, expected); }",
        },
        {
          filename: "api/test/webhook.spec.ts",
          additions: 30,
          deletions: 0,
          patch:
            "+ it('rejects invalid signatures with 401', () => { verifySignature(bad); });",
        },
        {
          filename: "package-lock.json",
          additions: 1200,
          deletions: 800,
          patch: "+ lockfile noise",
        },
        {
          filename: "dist/bundle.min.js",
          additions: 1,
          deletions: 1,
          patch: "+ minified",
        },
      ],
    });

    expect(result.summary).toContain("PR #42");
    expect(result.summary).toContain("abcdef123456");
    expect(result.summary).toContain("Analyzed 2 of 4 changed files (+75/-2)");
    expect(result.analyzedFiles).toEqual([
      "api/src/github/webhook.ts",
      "api/test/webhook.spec.ts",
    ]);
    expect(result.omittedFiles).toEqual([
      "package-lock.json",
      "dist/bundle.min.js",
    ]);
    expect(result.omissionReason).toContain("lockfile/generated/binary filter");
    expect(result.summary).toContain("Disclosure:");

    expect(result.criteriaChecklist).toHaveLength(3);
    expect(result.criteriaChecklist[0].status).toBe("addressed");
    expect(result.criteriaChecklist[1].status).toBe("addressed");
    expect(result.criteriaChecklist[2].status).toBe("unverified");
  });

  it("enforces file count budget caps and explicitly discloses omitted files", () => {
    const files = Array.from({ length: 15 }, (_, idx) => ({
      filename: `src/feature/file-${idx + 1}.ts`,
      additions: 5,
      deletions: 1,
      patch: `+ export const item${idx + 1} = true;`,
    }));

    const result = summarizeDiffAgainstCriteria({
      prNumber: 99,
      commitSha: "11223344556677889900",
      taskKey: "CL-9",
      taskTitle: "Large refactor",
      acceptanceCriteria: ["Refactor feature files cleanly"],
      files,
    });

    expect(result.analyzedFiles).toHaveLength(12);
    expect(result.omittedFiles).toHaveLength(3);
    expect(result.omittedFiles).toEqual([
      "src/feature/file-13.ts",
      "src/feature/file-14.ts",
      "src/feature/file-15.ts",
    ]);
    expect(result.omissionReason).toContain("diff budget cap");
  });
});
