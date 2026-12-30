import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import {
  PrismaClient,
  WorkflowCategory,
  WorkspaceRole,
} from "@prisma/client";
import {
  inferColumnCategory,
  normalizeColumnKey,
  type WorkflowCategory as SharedWorkflowCategory,
} from "../../shared/contracts";
import { hashPassword, normalizeEmail } from "../src/auth/crypto.util";

type SeedFile = {
  boards: Array<{
    name: string;
    columns: Array<{
      name: string;
      tasks: Array<{
        title: string;
        description: string;
        subtasks: Array<{ title: string; isCompleted: boolean }>;
      }>;
    }>;
  }>;
};

function toPrismaCategory(category: SharedWorkflowCategory): WorkflowCategory {
  switch (category) {
    case "backlog":
      return WorkflowCategory.BACKLOG;
    case "todo":
      return WorkflowCategory.TODO;
    case "in_progress":
      return WorkflowCategory.IN_PROGRESS;
    case "review":
      return WorkflowCategory.REVIEW;
    case "done":
      return WorkflowCategory.DONE;
    default:
      return WorkflowCategory.CUSTOM;
  }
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
  if (letters.length >= 2) return letters;
  const fallback = boardName
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 3)
    .toUpperCase();
  return fallback || "KAN";
}

export async function seedDemoWorkspace(
  prisma: PrismaClient,
  options?: { reset?: boolean; slug?: string },
) {
  const slug =
    options?.slug ?? process.env.LOCAL_DEMO_WORKSPACE_SLUG ?? "demo-local";
  const dataPath = path.resolve(__dirname, "../../src/board/data.json");
  const raw = fs.readFileSync(dataPath, "utf8");
  const seedData = JSON.parse(raw) as SeedFile;

  // Seed two local development accounts so two-user collaboration and
  // cross-workspace isolation can be exercised immediately.
  const demoPassword = process.env.DEMO_USER_PASSWORD ?? "demo-password-123";
  const alice = await prisma.user.upsert({
    where: { email: normalizeEmail("alice@folio.local") },
    update: {},
    create: {
      email: normalizeEmail("alice@folio.local"),
      name: "Alice Owner",
      passwordHash: hashPassword(demoPassword),
    },
  });

  const bob = await prisma.user.upsert({
    where: { email: normalizeEmail("bob@folio.local") },
    update: {},
    create: {
      email: normalizeEmail("bob@folio.local"),
      name: "Bob Collaborator",
      passwordHash: hashPassword(demoPassword),
    },
  });

  const workspace = await prisma.workspace.upsert({
    where: { slug },
    update: {},
    create: {
      slug,
      name: "Local Demo Workspace",
    },
  });

  await prisma.membership.upsert({
    where: {
      workspaceId_userId: { workspaceId: workspace.id, userId: alice.id },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      userId: alice.id,
      role: WorkspaceRole.OWNER,
    },
  });

  const bobWorkspace = await prisma.workspace.upsert({
    where: { slug: "bob-private" },
    update: {},
    create: {
      slug: "bob-private",
      name: "Bob Private Workspace",
    },
  });

  await prisma.membership.upsert({
    where: {
      workspaceId_userId: { workspaceId: bobWorkspace.id, userId: bob.id },
    },
    update: {},
    create: {
      workspaceId: bobWorkspace.id,
      userId: bob.id,
      role: WorkspaceRole.OWNER,
    },
  });

  if (options?.reset) {
    await prisma.importBatch.deleteMany({
      where: { workspaceId: workspace.id },
    });
    await prisma.board.deleteMany({ where: { workspaceId: workspace.id } });
  }

  const existingCount = await prisma.board.count({
    where: { workspaceId: workspace.id },
  });
  if (existingCount > 0) {
    return { workspace, seededBoards: 0, skipped: true };
  }

  for (let bIdx = 0; bIdx < seedData.boards.length; bIdx++) {
    const boardDef = seedData.boards[bIdx];
    const keyPrefix = deriveKeyPrefix(boardDef.name);
    let taskCounter = 1;

    await prisma.$transaction(async (tx) => {
      const board = await tx.board.create({
        data: {
          workspaceId: workspace.id,
          name: boardDef.name,
          keyPrefix,
          position: bIdx,
          revision: 1,
          nextTaskNumber: 1,
        },
      });

      for (let cIdx = 0; cIdx < boardDef.columns.length; cIdx++) {
        const colDef = boardDef.columns[cIdx];
        const col = await tx.column.create({
          data: {
            boardId: board.id,
            name: colDef.name.trim(),
            normalizedName: normalizeColumnKey(colDef.name),
            category: toPrismaCategory(inferColumnCategory(colDef.name)),
            position: cIdx,
          },
        });

        for (let tIdx = 0; tIdx < colDef.tasks.length; tIdx++) {
          const taskDef = colDef.tasks[tIdx];
          const taskKey = `${keyPrefix}-${taskCounter++}`;
          await tx.task.create({
            data: {
              boardId: board.id,
              columnId: col.id,
              taskKey,
              title: taskDef.title.trim(),
              description: taskDef.description ?? "",
              position: tIdx,
              subtasks: {
                create: taskDef.subtasks.map((s, sIdx) => ({
                  title: s.title.trim(),
                  isCompleted: s.isCompleted,
                  position: sIdx,
                })),
              },
            },
          });
        }
      }

      await tx.board.update({
        where: { id: board.id },
        data: { nextTaskNumber: taskCounter },
      });
    });
  }

  return {
    workspace,
    seededBoards: seedData.boards.length,
    skipped: false,
  };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  const reset = process.argv.includes("--reset");
  seedDemoWorkspace(prisma, { reset })
    .then((result) => {
      console.log(
        result.skipped
          ? `Seed skipped: workspace "${result.workspace.slug}" already has boards. Demo accounts ensured (alice@folio.local, bob@folio.local).`
          : `Seeded ${result.seededBoards} boards into workspace "${result.workspace.slug}" with demo accounts (alice@folio.local, bob@folio.local).`,
      );
    })
    .catch((error) => {
      console.error("Failed to seed database:", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
