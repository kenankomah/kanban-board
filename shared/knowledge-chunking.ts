export interface ParsedDocumentSection {
  heading: string;
  headingPath: string;
  anchor: string;
  content: string;
  position: number;
}

export interface ParsedDocumentChunk {
  sectionIndex: number;
  headingPath: string;
  anchor: string;
  content: string;
  tokenCount: number;
  position: number;
}

export function normalizeMarkdownContent(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").trim();
}

export function slugifyAnchor(text: string): string {
  const base = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "section";
}

export function estimateTokenCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

/**
 * Splits Markdown into heading-aligned sections preserving nested heading paths
 * (e.g. "CompanyLens > Architecture decision") and stable unique anchors.
 */
export function parseDocumentSections(
  title: string,
  rawContent: string,
): ParsedDocumentSection[] {
  const content = normalizeMarkdownContent(rawContent);
  if (!content) return [];

  const lines = content.split("\n");
  const headingStack: Array<{ level: number; text: string }> = [];
  const rawSections: Array<{
    heading: string;
    headingPath: string;
    bodyLines: string[];
  }> = [];

  let currentHeading = title.trim() || "Overview";
  let currentPath = currentHeading;
  let currentLines: string[] = [];

  const flush = () => {
    const body = currentLines.join("\n").trim();
    if (body) {
      rawSections.push({
        heading: currentHeading,
        headingPath: currentPath,
        bodyLines: [body],
      });
    }
    currentLines = [];
  };

  for (const line of lines) {
    const match = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (match) {
      flush();
      const level = match[1].length;
      const headingText = match[2].trim();
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({ level, text: headingText });
      currentHeading = headingText;
      currentPath = headingStack.map((item) => item.text).join(" > ");
    } else {
      currentLines.push(line);
    }
  }
  flush();

  if (rawSections.length === 0) {
    rawSections.push({
      heading: title.trim() || "Overview",
      headingPath: title.trim() || "Overview",
      bodyLines: [content],
    });
  }

  const usedAnchors = new Map<string, number>();
  return rawSections.map((sec, idx) => {
    const baseAnchor = slugifyAnchor(sec.heading);
    const seenCount = usedAnchors.get(baseAnchor) ?? 0;
    usedAnchors.set(baseAnchor, seenCount + 1);
    const anchor = seenCount === 0 ? baseAnchor : `${baseAnchor}-${seenCount + 1}`;
    return {
      heading: sec.heading,
      headingPath: sec.headingPath,
      anchor,
      content: sec.bodyLines.join("\n").trim(),
      position: idx,
    };
  });
}

/**
 * Produces heading-aligned chunks from parsed sections, splitting oversized
 * sections along paragraph boundaries so each chunk remains focused and
 * self-contained for both full-text search and vector similarity.
 */
export function buildHeadingAlignedChunks(
  sections: ParsedDocumentSection[],
  maxChunkChars = 1000,
): ParsedDocumentChunk[] {
  const chunks: ParsedDocumentChunk[] = [];
  let globalPos = 0;

  for (let sIdx = 0; sIdx < sections.length; sIdx++) {
    const section = sections[sIdx];
    const headerPrefix = `${section.headingPath}\n`;
    const paragraphs = section.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (paragraphs.length === 0) continue;

    let buffer = "";
    const pushBuffer = () => {
      const body = buffer.trim();
      if (!body) return;
      const chunkText = `${headerPrefix}${body}`;
      chunks.push({
        sectionIndex: sIdx,
        headingPath: section.headingPath,
        anchor: section.anchor,
        content: chunkText,
        tokenCount: estimateTokenCount(chunkText),
        position: globalPos++,
      });
      buffer = "";
    };

    for (const para of paragraphs) {
      if (!buffer) {
        if (para.length <= maxChunkChars) {
          buffer = para;
        } else {
          // Hard-wrap a very long single paragraph cleanly on whitespace
          let cursor = 0;
          while (cursor < para.length) {
            let end = Math.min(cursor + maxChunkChars, para.length);
            if (end < para.length) {
              const lastSpace = para.lastIndexOf(" ", end);
              if (lastSpace > cursor + Math.floor(maxChunkChars * 0.5)) {
                end = lastSpace;
              }
            }
            buffer = para.slice(cursor, end).trim();
            pushBuffer();
            cursor = end;
          }
        }
      } else if (buffer.length + 2 + para.length <= maxChunkChars) {
        buffer = `${buffer}\n\n${para}`;
      } else {
        pushBuffer();
        buffer = para;
      }
    }
    pushBuffer();
  }

  return chunks;
}
