-- Backfill workspaceId and sanitize any orphaned boardId rows before adding FKs
ALTER TABLE "GitHubWebhookDelivery" ADD COLUMN "workspaceId" TEXT;

UPDATE "GitHubWebhookDelivery" d
SET "workspaceId" = b."workspaceId"
FROM "Board" b
WHERE d."boardId" = b."id";

UPDATE "GitHubWebhookDelivery" d
SET "boardId" = NULL
WHERE d."boardId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "Board" b WHERE b."id" = d."boardId");

CREATE INDEX "GitHubWebhookDelivery_workspaceId_receivedAt_idx"
  ON "GitHubWebhookDelivery"("workspaceId", "receivedAt");

ALTER TABLE "GitHubWebhookDelivery"
  ADD CONSTRAINT "GitHubWebhookDelivery_workspaceId_fkey"
  FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GitHubWebhookDelivery"
  ADD CONSTRAINT "GitHubWebhookDelivery_boardId_fkey"
  FOREIGN KEY ("boardId") REFERENCES "Board"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Enforce non-self-dependency invariant on TaskDependency at database level
DELETE FROM "TaskDependency" WHERE "taskId" = "dependsOnTaskId";

ALTER TABLE "TaskDependency"
  ADD CONSTRAINT "TaskDependency_no_self_dependency_check"
  CHECK ("taskId" <> "dependsOnTaskId");
