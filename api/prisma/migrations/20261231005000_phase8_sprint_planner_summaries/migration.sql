-- CreateEnum
CREATE TYPE "SprintProposalStatus" AS ENUM ('PENDING', 'APPLIED', 'EXPIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BoardSummaryKind" AS ENUM ('STANDUP', 'WEEKLY');

-- CreateTable
CREATE TABLE "SprintProposal" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "baseBoardRevision" INTEGER NOT NULL,
    "goal" TEXT NOT NULL,
    "scope" JSONB NOT NULL,
    "status" "SprintProposalStatus" NOT NULL DEFAULT 'PENDING',
    "items" JSONB NOT NULL,
    "validation" JSONB NOT NULL,
    "appliedItemIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "appliedBoardRevision" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SprintProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardSummary" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "kind" "BoardSummaryKind" NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'on_demand',
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "boardRevision" INTEGER NOT NULL,
    "metrics" JSONB NOT NULL,
    "narrative" TEXT NOT NULL,
    "citations" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoardSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SummarySchedule" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "boardId" TEXT NOT NULL,
    "standupEnabled" BOOLEAN NOT NULL DEFAULT false,
    "weeklyEnabled" BOOLEAN NOT NULL DEFAULT false,
    "standupHourUtc" INTEGER NOT NULL DEFAULT 9,
    "weeklyDayUtc" INTEGER NOT NULL DEFAULT 1,
    "weeklyHourUtc" INTEGER NOT NULL DEFAULT 9,
    "lastStandupAt" TIMESTAMP(3),
    "lastWeeklyAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SummarySchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SprintProposal_boardId_createdAt_idx" ON "SprintProposal"("boardId", "createdAt");

-- CreateIndex
CREATE INDEX "SprintProposal_workspaceId_status_idx" ON "SprintProposal"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "BoardSummary_boardId_kind_createdAt_idx" ON "BoardSummary"("boardId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "BoardSummary_workspaceId_createdAt_idx" ON "BoardSummary"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SummarySchedule_boardId_key" ON "SummarySchedule"("boardId");

-- CreateIndex
CREATE INDEX "SummarySchedule_standupEnabled_weeklyEnabled_idx" ON "SummarySchedule"("standupEnabled", "weeklyEnabled");

-- AddForeignKey
ALTER TABLE "SprintProposal" ADD CONSTRAINT "SprintProposal_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SprintProposal" ADD CONSTRAINT "SprintProposal_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SprintProposal" ADD CONSTRAINT "SprintProposal_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardSummary" ADD CONSTRAINT "BoardSummary_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardSummary" ADD CONSTRAINT "BoardSummary_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardSummary" ADD CONSTRAINT "BoardSummary_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SummarySchedule" ADD CONSTRAINT "SummarySchedule_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SummarySchedule" ADD CONSTRAINT "SummarySchedule_boardId_fkey" FOREIGN KEY ("boardId") REFERENCES "Board"("id") ON DELETE CASCADE ON UPDATE CASCADE;
