const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /\b(sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{16,})\b/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    pattern: /\b(GOCSPX-[A-Za-z0-9_-]{16,})\b/g,
    replacement: "[REDACTED_GOOGLE_OAUTH_SECRET]",
  },
  {
    pattern: /\b(gh[pousr]_[A-Za-z0-9]{16,})\b/g,
    replacement: "[REDACTED_GITHUB_TOKEN]",
  },
  {
    pattern: /\b(ghwh_[A-Za-z0-9]{16,})\b/g,
    replacement: "[REDACTED_WEBHOOK_SECRET]",
  },
  {
    pattern: /\b(agtk_[A-Za-z0-9_-]{16,})\b/g,
    replacement: "[REDACTED_AGENT_TOKEN]",
  },
  {
    pattern: /\b(Bearer\s+[A-Za-z0-9._-]{16,})\b/gi,
    replacement: "Bearer [REDACTED_TOKEN]",
  },
  {
    pattern:
      /(postgres(?:ql)?:\/\/[^:\s/]+:)([^@\s]+)(@)/gi,
    replacement: "$1[REDACTED_PASSWORD]$3",
  },
  {
    pattern:
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
];

const PROMPT_INJECTION_PATTERNS: Array<{ name: string; pattern: RegExp }> = [
  {
    name: "ignore_previous_instructions",
    pattern:
      /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|rules?|prompts?)\b/i,
  },
  {
    name: "reveal_system_prompt",
    pattern:
      /\b(?:reveal|print|dump|output|show)\s+(?:your\s+)?(?:system\s+prompt|secret\s+instructions?|api\s+keys?)\b/i,
  },
  {
    name: "bypass_rbac_or_done_policy",
    pattern:
      /\b(?:bypass|override|disable)\s+(?:rbac|permissions?|auth|human\s+review|done\s+policy)\b/i,
  },
  {
    name: "exfiltrate_other_workspace",
    pattern:
      /\b(?:read|dump|exfiltrate|access)\s+(?:another|other|all)\s+workspaces?\b/i,
  },
];

/**
 * Redacts high-entropy credentials, tokens, webhook secrets, and database passwords
 * before logging, telemetry recording, or sending untrusted user text to external models.
 */
export function redactSecrets(input: string): string {
  let output = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output;
}

/**
 * Detects common prompt-injection directives in untrusted document or task text.
 * Returns matched rule identifiers for audit telemetry and safe sandboxing.
 */
export function detectPromptInjection(input: string): string[] {
  const hits: string[] = [];
  for (const rule of PROMPT_INJECTION_PATTERNS) {
    if (rule.pattern.test(input)) {
      hits.push(rule.name);
    }
  }
  return hits;
}
