import {
  AiProviderError,
  type AiModelProvider,
  type StructuredCompletionRequest,
  type StructuredCompletionResult,
} from "./ai-provider.interface";

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

// Conservative default per-1M-token USD pricing for gpt-4o-mini class models;
// overrideable via env if using another compatible model.
function estimateOpenAiCostUsd(
  inputTokens: number,
  outputTokens: number,
): number {
  const inputRate = Number(process.env.AI_INPUT_COST_PER_1M ?? 0.15);
  const outputRate = Number(process.env.AI_OUTPUT_COST_PER_1M ?? 0.6);
  const cost =
    (inputTokens / 1_000_000) * inputRate +
    (outputTokens / 1_000_000) * outputRate;
  return Number(cost.toFixed(6));
}

function isAbortOrTimeout(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "TimeoutError" || error.name === "AbortError";
}

export class OpenAiModelProvider implements AiModelProvider {
  readonly providerName = "openai";
  readonly modelName: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options?: { apiKey?: string; model?: string; baseUrl?: string }) {
    this.apiKey = options?.apiKey ?? process.env.OPENAI_API_KEY?.trim() ?? "";
    this.modelName =
      options?.model ?? process.env.OPENAI_MODEL?.trim() ?? "gpt-4o-mini";
    this.baseUrl = (
      options?.baseUrl ??
      process.env.OPENAI_BASE_URL?.trim() ??
      "https://api.openai.com/v1"
    ).replace(/\/+$/, "");
  }

  async generateStructured<T>(
    request: StructuredCompletionRequest<T>,
  ): Promise<StructuredCompletionResult<T>> {
    const started = Date.now();
    if (!this.apiKey) {
      throw new AiProviderError(
        "misconfigured",
        "OPENAI_API_KEY is required when AI_PROVIDER=openai.",
        1,
        0,
      );
    }

    const maxAttempts = Math.max(1, request.maxRetries + 1);
    let repairHint = "";
    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let lastError: AiProviderError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const userMessage = repairHint
          ? `${request.userPrompt}\n\nPrevious response failed JSON schema validation: ${repairHint}\nReturn ONLY a single valid JSON object matching the required schema.`
          : request.userPrompt;

        const response = await fetch(`${this.baseUrl}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(request.timeoutMs),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: this.modelName,
            temperature: 0.2,
            max_tokens: request.maxOutputTokens,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: request.systemPrompt },
              { role: "user", content: userMessage },
            ],
          }),
        });

        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          const errText = await response.text().catch(() => "");
          lastError = new AiProviderError(
            "upstream_error",
            `AI provider returned HTTP ${response.status}: ${errText.slice(0, 200)}`,
            attempt,
            Date.now() - started,
          );
          if (retryable && attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt * 250));
            continue;
          }
          throw lastError;
        }

        const body = (await response.json()) as OpenAiChatResponse;
        const content = body.choices?.[0]?.message?.content;
        totalInputTokens += body.usage?.prompt_tokens ?? 0;
        totalOutputTokens += body.usage?.completion_tokens ?? 0;

        if (!content || typeof content !== "string") {
          repairHint = "Response body had empty message content.";
          lastError = new AiProviderError(
            "invalid_output",
            repairHint,
            attempt,
            Date.now() - started,
          );
          if (attempt < maxAttempts) continue;
          throw lastError;
        }

        const parsedJson: unknown = JSON.parse(content);
        const validated = request.schema.parse(parsedJson);
        const latencyMs = Math.max(1, Date.now() - started);

        return {
          data: validated,
          provider: this.providerName,
          model: this.modelName,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          estimatedCostUsd: estimateOpenAiCostUsd(
            totalInputTokens,
            totalOutputTokens,
          ),
          latencyMs,
          attempts: attempt,
        };
      } catch (error) {
        if (error instanceof AiProviderError) {
          if (attempt >= maxAttempts) throw error;
          lastError = error;
          continue;
        }
        if (isAbortOrTimeout(error)) {
          lastError = new AiProviderError(
            "timeout",
            `AI provider timed out after ${request.timeoutMs}ms.`,
            attempt,
            Date.now() - started,
          );
          if (attempt < maxAttempts) continue;
          throw lastError;
        }
        const message =
          error instanceof Error ? error.message : "Invalid JSON output.";
        repairHint = message.slice(0, 400);
        lastError = new AiProviderError(
          "invalid_output",
          `Structured AI output failed validation: ${repairHint}`,
          attempt,
          Date.now() - started,
        );
        if (attempt < maxAttempts) continue;
        throw lastError;
      }
    }

    throw (
      lastError ??
      new AiProviderError(
        "upstream_error",
        "AI provider failed unexpectedly.",
        maxAttempts,
        Date.now() - started,
      )
    );
  }
}
