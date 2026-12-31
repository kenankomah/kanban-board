-- CreateEnum
CREATE TYPE "GitHubLinkKind" AS ENUM ('PULL_REQUEST', 'COMMIT', 'CHECK_RUN');

-- CreateEnum
CREATE TYPE "GitHubDiffJobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "GitHubRepoLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "installationId" TEXT NOT NULL,
    "repositoryId" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "repo" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "webhookSecret" TEXT NOT NULL,
    "autoMoveToReview" BOOLEAN NOT NULL DEFAULT true,
    "summarizeDiffs" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubRepoLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubWebhookDelivery" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "repositoryId" TEXT,
    "installationId" TEXT,
    "boardId" TEXT,
    "status" TEXT NOT NULL,
    "resultSummary" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "GitHubWebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubTaskLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "kind" "GitHubLinkKind" NOT NULL,
    "externalId" TEXT NOT NULL,
    "number" INTEGER,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "headSha" TEXT,
    "branch" TEXT,
    "authorLogin" TEXT,
    "checkConclusion" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GitHubTaskLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GitHubDiffJob" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "prNumber" INTEGER NOT NULL,
    "commitSha" TEXT NOT NULL,
    "status" "GitHubDiffJobStatus" NOT NULL DEFAULT 'QUEUED',
    "files" JSONB NOT NULL,
    "summary" TEXT,
    "criteriaChecklist" JSONB,
    "omittedFiles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "omissionReason" TEXT,
    "errorMessage" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "GitHubDiffJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GitHubRepoLink_boardId_key" ON "GitHubRepoLink"("boardId");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubRepoLink_repositoryId_key" ON "GitHubRepoLink"("repositoryId");

-- CreateIndex
CREATE INDEX "GitHubRepoLink_workspaceId_idx" ON "GitHubRepoLink"("workspaceId");

-- CreateIndex
CREATE INDEX "GitHubRepoLink_installationId_repositoryId_idx" ON "GitHubRepoLink"("installationId", "repositoryId");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubWebhookDelivery_deliveryId_key" ON "GitHubWebhookDelivery"("deliveryId");

-- CreateIndex
CREATE INDEX "GitHubWebhookDelivery_boardId_receivedAt_idx" ON "GitHubWebhookDelivery"("boardId", "receivedAt");

-- CreateIndex
CREATE INDEX "GitHubWebhookDelivery_repositoryId_receivedAt_idx" ON "GitHubWebhookDelivery"("repositoryId", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GitHubTaskLink_taskId_kind_externalId_key" ON "GitHubTaskLink"("taskId", "kind", "externalId");

-- CreateIndex
CREATE INDEX "GitHubTaskLink_boardId_kind_idx" ON "GitHubTaskLink"("boardId", "kind");

-- CreateIndex
CREATE INDEX "GitHubTaskLink_taskId_updatedAt_idx" ON "GitHubTaskLink"("taskId", "updatedAt");

-- CreateIndex
CREATE INDEX "GitHubDiffJob_status_queuedAt_idx" ON "GitHubDiffJob"("status", "queuedAt");

-- CreateIndex
CREATE INDEX "GitHubDiffJob_boardId_queuedAt_idx" ON "GitHubDiffJob"("boardId", "queuedAt");

-- CreateIndex
CREATE INDEX "GitHubDiffJob_taskId_queuedAt_idx" ON "GitHubDiffJob"("taskId", "queuedAt");

-- AddForeignKey
ALTER TABLE "GitHubRepoLink" ADD CONSTRAINT "GitHubRepoLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubRepoLink" ADD CONSTRAINT "GitHubRepoLink_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubRepoLink" ADD CONSTRAINT "GitHubRepoLink_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubTaskLink" ADD CONSTRAINT "GitHubTaskLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubTaskLink" ADD CONSTRAINT "GitHubTaskLink_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubTaskLink" ADD CONSTRAINT "GitHubTaskLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubDiffJob" ADD CONSTRAINT "GitHubDiffJob_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubDiffJob" ADD CONSTRAINT "GitHubDiffJob_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GitHubDiffJob" ADD CONSTRAINT "GitHubDiffJob_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
