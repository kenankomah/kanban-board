import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ActorType, WorkspaceRole } from "@prisma/client";
import type { WorkspaceRoleDto } from "../../../shared/contracts";
import { PrismaService } from "../prisma/prisma.service";

export type PolicyAction =
  | "workspace:read"
  | "workspace:manage_members"
  | "workspace:delete"
  | "board:read"
  | "board:create"
  | "board:update"
  | "board:delete"
  | "board:import"
  | "task:read"
  | "task:write"
  | "task:delete"
  | "activity:read";

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  actorType: ActorType;
  /**
   * Optional narrower scope ceiling for agent credentials (Phase 4).
   * Effective permissions are always the intersection of the user's live
   * workspace role and this scope set.
   */
  agentScopes?: ReadonlySet<PolicyAction>;
}

const VIEWER_PERMISSIONS: ReadonlySet<PolicyAction> = new Set([
  "workspace:read",
  "board:read",
  "task:read",
  "activity:read",
]);

const EDITOR_PERMISSIONS: ReadonlySet<PolicyAction> = new Set([
  ...VIEWER_PERMISSIONS,
  "board:create",
  "board:update",
  "board:import",
  "task:write",
  "task:delete",
]);

const OWNER_PERMISSIONS: ReadonlySet<PolicyAction> = new Set([
  ...EDITOR_PERMISSIONS,
  "workspace:manage_members",
  "workspace:delete",
  "board:delete",
]);

export const ROLE_PERMISSIONS: Record<
  WorkspaceRole,
  ReadonlySet<PolicyAction>
> = {
  [WorkspaceRole.VIEWER]: VIEWER_PERMISSIONS,
  [WorkspaceRole.EDITOR]: EDITOR_PERMISSIONS,
  [WorkspaceRole.OWNER]: OWNER_PERMISSIONS,
};

export function fromPrismaRole(role: WorkspaceRole): WorkspaceRoleDto {
  switch (role) {
    case WorkspaceRole.OWNER:
      return "owner";
    case WorkspaceRole.EDITOR:
      return "editor";
    case WorkspaceRole.VIEWER:
      return "viewer";
  }
}

export function toPrismaRole(role: WorkspaceRoleDto): WorkspaceRole {
  switch (role) {
    case "owner":
      return WorkspaceRole.OWNER;
    case "editor":
      return WorkspaceRole.EDITOR;
    case "viewer":
      return WorkspaceRole.VIEWER;
  }
}

/**
 * Pure reusable policy check. Agent credentials (when present) can only narrow,
 * never expand, the issuing user's live workspace role.
 */
export function canPerform(
  role: WorkspaceRole,
  action: PolicyAction,
  agentScopes?: ReadonlySet<PolicyAction>,
): boolean {
  if (!ROLE_PERMISSIONS[role].has(action)) return false;
  if (agentScopes && !agentScopes.has(action)) return false;
  return true;
}

export function assertCanPerform(
  role: WorkspaceRole,
  action: PolicyAction,
  agentScopes?: ReadonlySet<PolicyAction>,
): void {
  if (!canPerform(role, action, agentScopes)) {
    throw new ForbiddenException(
      `Role "${fromPrismaRole(role)}" is not permitted to perform "${action}".`,
    );
  }
}

@Injectable()
export class AccessPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveDefaultWorkspaceId(actor: AuthenticatedActor): Promise<string> {
    const first = await this.prisma.membership.findFirst({
      where: { userId: actor.id },
      orderBy: { createdAt: "asc" },
      select: { workspaceId: true },
    });
    if (!first) {
      throw new NotFoundException("No accessible workspace was found.");
    }
    return first.workspaceId;
  }

  async requireWorkspaceAccess(
    actor: AuthenticatedActor,
    workspaceId: string,
    action: PolicyAction,
  ): Promise<{ workspaceId: string; role: WorkspaceRole }> {
    const membership = await this.prisma.membership.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: actor.id },
      },
      select: { role: true },
    });
    if (!membership) {
      throw new NotFoundException(`Workspace "${workspaceId}" was not found.`);
    }
    assertCanPerform(membership.role, action, actor.agentScopes);
    return { workspaceId, role: membership.role };
  }

  async requireBoardAccess(
    actor: AuthenticatedActor,
    boardId: string,
    action: PolicyAction,
  ): Promise<{ boardId: string; workspaceId: string; role: WorkspaceRole }> {
    const board = await this.prisma.board.findUnique({
      where: { id: boardId },
      select: { id: true, workspaceId: true },
    });
    if (!board) {
      throw new NotFoundException(`Board "${boardId}" was not found.`);
    }
    const membership = await this.prisma.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: board.workspaceId,
          userId: actor.id,
        },
      },
      select: { role: true },
    });
    // Return 404 rather than 403 for non-members so guessing IDs from another
    // workspace cannot reveal whether the board exists.
    if (!membership) {
      throw new NotFoundException(`Board "${boardId}" was not found.`);
    }
    assertCanPerform(membership.role, action, actor.agentScopes);
    return {
      boardId: board.id,
      workspaceId: board.workspaceId,
      role: membership.role,
    };
  }

  async requireTaskAccess(
    actor: AuthenticatedActor,
    taskId: string,
    action: PolicyAction,
  ): Promise<{
    taskId: string;
    boardId: string;
    workspaceId: string;
    role: WorkspaceRole;
  }> {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, archivedAt: null },
      select: {
        id: true,
        boardId: true,
        board: { select: { workspaceId: true } },
      },
    });
    if (!task) {
      throw new NotFoundException(`Task "${taskId}" was not found.`);
    }
    const membership = await this.prisma.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: task.board.workspaceId,
          userId: actor.id,
        },
      },
      select: { role: true },
    });
    if (!membership) {
      throw new NotFoundException(`Task "${taskId}" was not found.`);
    }
    assertCanPerform(membership.role, action, actor.agentScopes);
    return {
      taskId: task.id,
      boardId: task.boardId,
      workspaceId: task.board.workspaceId,
      role: membership.role,
    };
  }
}
