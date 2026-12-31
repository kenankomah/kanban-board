import type { z } from "zod";

export const AI_MODEL_PROVIDER = Symbol("AI_MODEL_PROVIDER");

export type AiOperation = "refine_task" | "brief_proposal" | "ask_board";

export interface StructuredCompletionRequest<T> {
  operation: AiOperation;
  promptVersion: string;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  timeoutMs: number;
  maxRetries: number;
  stubContext?: unknown;
}

export interface StructuredCompletionResult<T> {
  data: T;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  attempts: number;
}

export class AiProviderError extends Error {
  readonly code: "timeout" | "invalid_output" | "upstream_error" | "misconfigured";
  readonly attempts: number;
  readonly latencyMs: number;

  constructor(
    code: AiProviderError["code"],
    message: string,
    attempts: number,
    latencyMs: number,
  ) {
    super(message);
    this.name = "AiProviderError";
    this.code = code;
    this.attempts = attempts;
    this.latencyMs = latencyMs;
  }
}

export interface AiModelProvider {
  readonly providerName: string;
  readonly modelName: string;
  generateStructured<T>(
    request: StructuredCompletionRequest<T>,
  ): Promise<StructuredCompletionResult<T>>;
}
