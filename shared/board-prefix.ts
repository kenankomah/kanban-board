export const MAX_BOARD_KEY_PREFIX_LENGTH = 12;

export const BOARD_KEY_PREFIX_REGEX = /^[A-Z0-9]{1,12}$/;

export function normalizeKeyPrefix(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidKeyPrefix(raw: string): boolean {
  return BOARD_KEY_PREFIX_REGEX.test(normalizeKeyPrefix(raw));
}

export function deriveKeyPrefix(boardName: string): string {
  const letters = boardName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, "")[0])
    .filter(Boolean)
    .join("")
    .toUpperCase();
  if (letters.length >= 2) {
    return letters.slice(0, MAX_BOARD_KEY_PREFIX_LENGTH);
  }
  const fallback = boardName
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase();
  return fallback || "KAN";
}

/**
 * Resolves a workspace-unique board key prefix from a base prefix.
 * E.g. "PL" -> "PL", then "PL2", "PL3", ... while respecting the 12-char limit.
 */
export function resolveUniqueKeyPrefix(
  basePrefix: string,
  existingPrefixes: Iterable<string>,
): string {
  const normalizedBase =
    normalizeKeyPrefix(basePrefix)
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, MAX_BOARD_KEY_PREFIX_LENGTH) || "KAN";

  const used = new Set<string>();
  for (const prefix of existingPrefixes) {
    const normalized = normalizeKeyPrefix(prefix);
    if (normalized) used.add(normalized);
  }

  if (!used.has(normalizedBase)) {
    return normalizedBase;
  }

  let suffix = 2;
  while (true) {
    const suffixText = String(suffix);
    const maxBaseLen = Math.max(
      1,
      MAX_BOARD_KEY_PREFIX_LENGTH - suffixText.length,
    );
    const candidate = `${normalizedBase.slice(0, maxBaseLen)}${suffixText}`;
    if (!used.has(candidate)) {
      return candidate;
    }
    suffix += 1;
  }
}

const VALID_TASK_KEY_REGEX = /^([A-Z0-9]{1,12})-([1-9][0-9]*)$/;

export function extractPrefixFromTaskKey(
  taskKey: string | null | undefined,
): string | null {
  if (typeof taskKey !== "string") return null;
  const match = VALID_TASK_KEY_REGEX.exec(taskKey.trim().toUpperCase());
  return match ? match[1] : null;
}
