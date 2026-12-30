import {
  type BriefProposalModelOutput,
  type BriefSection,
  type DraftTaskProposal,
  type RefineTaskProposal,
} from "../../../shared/contracts";
import {
  AiProviderError,
  type AiModelProvider,
  type StructuredCompletionRequest,
  type StructuredCompletionResult,
} from "./ai-provider.interface";

export interface RefineStubContext {
  boardName: string;
  columnName: string;
  taskKey: string;
  title: string;
  description: string;
  existingSubtasks: string[];
  existingAcceptanceCriteria: string[];
  instruction?: string;
}

export interface BriefStubContext {
  boardName: string;
  sections: BriefSection[];
}

export type StubFault = "invalid_json" | "invalid_schema" | "timeout";

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function splitSentences(content: string): string[] {
  return content
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter((line) => line.length >= 6);
}

function normalizeSentence(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function inferDependenciesFromContent(
  section: BriefSection,
  previousTasks: Array<{ draftId: string; heading: string }>,
): string[] {
  if (previousTasks.length === 0) return [];
  const lower = section.content.toLowerCase();
  const matched: string[] = [];

  // Look for explicit ordering cues referencing a prior section's topic
  const hasOrderCue = /\b(after|once|following|builds on|depends on|requires)\b/.test(
    lower,
  );
  if (hasOrderCue) {
    for (const prev of previousTasks) {
      const keywords = prev.heading
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && w !== "company");
      if (keywords.some((kw) => lower.includes(kw))) {
        matched.push(prev.draftId);
      }
    }
    if (matched.length === 0) {
      matched.push(previousTasks[previousTasks.length - 1].draftId);
    }
  }

  return Array.from(new Set(matched));
}

function buildRefineProposal(ctx: RefineStubContext): RefineTaskProposal {
  const baseDesc = ctx.description.trim();
  const focusNote = ctx.instruction?.trim()
    ? `\n\nRefinement focus: ${ctx.instruction.trim()}`
    : "";

  const description = baseDesc
    ? `${baseDesc}\n\nImplementation scope for ${ctx.taskKey} (${ctx.title}) on "${ctx.boardName}" (${ctx.columnName}): verify edge cases, input validation, and end-to-end persistence.${focusNote}`
    : `Deliver "${ctx.title}" (${ctx.taskKey}) for "${ctx.boardName}" (${ctx.columnName}). Cover core behavior, error states, and automated test verification.${focusNote}`;

  const existingLower = new Set(
    ctx.existingSubtasks.map((s) => s.trim().toLowerCase()),
  );
  const candidateSubtasks = [
    `Define inputs, validation rules, and edge cases for ${ctx.title}`,
    `Implement core changes for ${ctx.title}`,
    `Add automated unit and integration tests covering ${ctx.title}`,
  ];
  const subtasks = candidateSubtasks
    .filter((title) => !existingLower.has(title.toLowerCase()))
    .map((title) => ({ title }));

  const acceptanceCriteria = [
    `"${ctx.title}" behaves reliably for valid and edge-case inputs without regressions.`,
    `State changes for ${ctx.taskKey} persist cleanly and surface clear errors on invalid input.`,
    `Automated checks verify the core workflow and failure paths for "${ctx.title}".`,
  ];

  return {
    description,
    subtasks: subtasks.length > 0 ? subtasks : [{ title: `Verify test coverage for ${ctx.title}` }],
    acceptanceCriteria,
    rationale: `Clarified scope, concrete implementation steps, and testable acceptance criteria for ${ctx.taskKey}.`,
  };
}

function buildBriefProposal(ctx: BriefStubContext): BriefProposalModelOutput {
  const columns = [
    { name: "Backlog", category: "backlog" as const },
    { name: "Todo", category: "todo" as const },
    { name: "Doing", category: "in_progress" as const },
    { name: "Review", category: "review" as const },
    { name: "Done", category: "done" as const },
  ];

  const previousTasks: Array<{ draftId: string; heading: string }> = [];
  const tasks: DraftTaskProposal[] = ctx.sections.map((section, idx) => {
    const draftId = `draft-${idx + 1}`;
    const sentences = splitSentences(section.content);
    const title = `Deliver ${section.heading}`.slice(0, 180);
    const description =
      section.content.trim() || `Implement requirements from "${section.heading}".`;

    const subtasks =
      sentences.length > 0
        ? sentences.slice(0, 4).map((sentence) => ({
            title: normalizeSentence(sentence).slice(0, 180),
          }))
        : [{ title: `Implement ${section.heading}` }];

    const acceptanceCriteria =
      sentences.length > 0
        ? sentences.slice(0, 4).map((sentence) => {
            const clean = normalizeSentence(sentence).replace(/\.$/, "");
            return `Verified: ${clean}.`.slice(0, 480);
          })
        : [`Requirements described under "${section.heading}" are implemented and verified.`];

    const dependsOn = inferDependenciesFromContent(section, previousTasks);
    const isArchitecture = /\b(architecture|database|schema|infrastructure|storage)\b/i.test(
      section.heading,
    );

    const draft: DraftTaskProposal = {
      draftId,
      title,
      description,
      columnCategory: isArchitecture || idx === 0 ? "todo" : "backlog",
      subtasks,
      acceptanceCriteria,
      sourceIds: [section.sourceId],
      dependsOn,
      inferred: false,
      possibleDuplicateOf: null,
    };

    previousTasks.push({ draftId, heading: section.heading });
    return draft;
  });

  return {
    boardName: ctx.boardName,
    columns,
    tasks,
  };
}

export class StubAiProvider implements AiModelProvider {
  readonly providerName = "stub";
  readonly modelName = "folio-deterministic-v1";
  private scriptedFaults: StubFault[] = [];

  /**
   * Test-only hook to script transient or permanent faults so retry, timeout,
   * and Zod schema rejection paths can be verified deterministically.
   */
  setScriptedFaults(faults: StubFault[]): void {
    this.scriptedFaults = [...faults];
  }

  async generateStructured<T>(
    request: StructuredCompletionRequest<T>,
  ): Promise<StructuredCompletionResult<T>> {
    const started = Date.now();
    const maxAttempts = Math.max(1, request.maxRetries + 1);
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const fault = this.scriptedFaults.shift();
      if (fault === "timeout") {
        lastError = new AiProviderError(
          "timeout",
          `AI request timed out after ${request.timeoutMs}ms.`,
          attempt,
          Date.now() - started,
        );
        if (attempt < maxAttempts) continue;
        throw lastError;
      }

      try {
        let rawPayload: string;
        if (fault === "invalid_json") {
          rawPayload = "{not valid json";
        } else if (fault === "invalid_schema") {
          rawPayload = JSON.stringify({ unexpected: true });
        } else if (request.operation === "refine_task") {
          rawPayload = JSON.stringify(
            buildRefineProposal(request.stubContext as RefineStubContext),
          );
        } else {
          rawPayload = JSON.stringify(
            buildBriefProposal(request.stubContext as BriefStubContext),
          );
        }

        const parsedJson: unknown = JSON.parse(rawPayload);
        const validated = request.schema.parse(parsedJson);
        const latencyMs = Math.max(1, Date.now() - started);
        const inputTokens = estimateTokens(
          `${request.systemPrompt}\n${request.userPrompt}`,
        );
        const outputTokens = estimateTokens(rawPayload);

        return {
          data: validated,
          provider: this.providerName,
          model: this.modelName,
          inputTokens,
          outputTokens,
          estimatedCostUsd: 0,
          latencyMs,
          attempts: attempt,
        };
      } catch (error) {
        lastError =
          error instanceof Error
            ? error
            : new Error("Failed to parse structured AI output.");
        if (attempt < maxAttempts) {
          continue;
        }
        throw new AiProviderError(
          "invalid_output",
          `Structured AI output failed validation after ${attempt} attempt(s): ${lastError.message}`,
          attempt,
          Date.now() - started,
        );
      }
    }

    throw new AiProviderError(
      "upstream_error",
      lastError?.message ?? "AI generation failed.",
      maxAttempts,
      Date.now() - started,
    );
  }
}
