/**
 * Parses and validates a TCP port number from an environment variable.
 * Fails fast with a clear error when the value is non-numeric, non-integer,
 * or outside the valid TCP port range (1..65535).
 */
export function parseApiPort(
  raw: string | undefined,
  fallback = 4000,
): number {
  if (raw === undefined || raw.trim() === "") {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid API_PORT "${raw}". Expected an integer between 1 and 65535.`,
    );
  }
  const port = Number(trimmed);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(
      `Invalid API_PORT "${raw}". Port must be an integer between 1 and 65535.`,
    );
  }
  return port;
}
