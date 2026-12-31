-- Normalize any existing board key prefixes to uppercase alphanumeric (1..12 chars, fallback 'KAN')
UPDATE "Board"
SET "keyPrefix" = COALESCE(
  NULLIF(
    LEFT(REGEXP_REPLACE(UPPER(TRIM("keyPrefix")), '[^A-Z0-9]', '', 'g'), 12),
    ''
  ),
  'KAN'
)
WHERE "keyPrefix" !~ '^[A-Z0-9]{1,12}$';

-- Deterministically deduplicate any existing (workspaceId, keyPrefix) collisions:
-- Keep the earliest board's prefix intact and assign suffixed prefixes (e.g. PL2, PL3)
-- to newer colliding boards WITHOUT modifying existing Task.taskKey rows so historical
-- GitHub references and audit logs remain intact.
DO $$
DECLARE
  rec RECORD;
  base_prefix TEXT;
  candidate TEXT;
  suffix INT;
  max_base_len INT;
BEGIN
  FOR rec IN
    SELECT "id", "workspaceId", "keyPrefix"
    FROM (
      SELECT
        "id",
        "workspaceId",
        "keyPrefix",
        ROW_NUMBER() OVER (
          PARTITION BY "workspaceId", "keyPrefix"
          ORDER BY "createdAt" ASC, "position" ASC, "id" ASC
        ) AS rn
      FROM "Board"
    ) ranked
    WHERE rn > 1
    ORDER BY "workspaceId", "keyPrefix", rn
  LOOP
    base_prefix := rec."keyPrefix";
    suffix := 2;
    LOOP
      max_base_len := GREATEST(1, 12 - LENGTH(suffix::text));
      candidate := LEFT(base_prefix, max_base_len) || suffix::text;
      EXIT WHEN NOT EXISTS (
        SELECT 1
        FROM "Board"
        WHERE "workspaceId" = rec."workspaceId"
          AND "keyPrefix" = candidate
      );
      suffix := suffix + 1;
    END LOOP;

    UPDATE "Board"
    SET "keyPrefix" = candidate
    WHERE "id" = rec."id";
  END LOOP;
END $$;

-- Enforce normalized format and workspace-wide uniqueness at the database level
ALTER TABLE "Board"
  ADD CONSTRAINT "Board_keyPrefix_format_check"
  CHECK ("keyPrefix" ~ '^[A-Z0-9]{1,12}$');

CREATE UNIQUE INDEX "Board_workspaceId_keyPrefix_key"
  ON "Board"("workspaceId", "keyPrefix");
