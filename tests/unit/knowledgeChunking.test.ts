import fs from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import {
  buildHeadingAlignedChunks,
  parseDocumentSections,
  slugifyAnchor,
} from "../../shared/knowledge-chunking";

const briefPath = path.resolve(
  __dirname,
  "..",
  "..",
  "fixtures",
  "companylens-brief.md",
);

test("parseDocumentSections extracts nested heading paths and stable anchors from CompanyLens brief", () => {
  const markdown = fs.readFileSync(briefPath, "utf8");
  const sections = parseDocumentSections("CompanyLens", markdown);

  expect(sections).toHaveLength(4);
  expect(sections.map((s) => s.headingPath)).toEqual([
    "CompanyLens > Company identity",
    "CompanyLens > Company profile",
    "CompanyLens > Filing timeline",
    "CompanyLens > Architecture decision",
  ]);
  expect(sections.map((s) => s.anchor)).toEqual([
    "company-identity",
    "company-profile",
    "filing-timeline",
    "architecture-decision",
  ]);

  const chunks = buildHeadingAlignedChunks(sections);
  expect(chunks).toHaveLength(4);
  expect(chunks[3].content).toContain("pgvector");
  expect(chunks[3].tokenCount).toBeGreaterThan(5);
});

test("buildHeadingAlignedChunks disambiguates duplicate headings and splits oversized sections on paragraph boundaries", () => {
  const longParaA = "Paragraph A ".repeat(60).trim();
  const longParaB = "Paragraph B ".repeat(60).trim();
  const md = [
    "# System Guide",
    "## Notes",
    longParaA,
    "",
    longParaB,
    "## Notes",
    "Second notes section body.",
  ].join("\n");

  const sections = parseDocumentSections("System Guide", md);
  expect(sections.map((s) => s.anchor)).toEqual(["notes", "notes-2"]);

  const chunks = buildHeadingAlignedChunks(sections, 800);
  expect(chunks.length).toBeGreaterThanOrEqual(3);
  expect(chunks[0].headingPath).toBe("System Guide > Notes");
  expect(chunks[chunks.length - 1].anchor).toBe("notes-2");
  expect(slugifyAnchor("Hello, World! (v2)")).toBe("hello-world-v2");
});
