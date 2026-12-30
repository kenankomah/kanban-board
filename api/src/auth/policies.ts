import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ActorType, WorkflowCategory, WorkspaceRole } from "@prisma/client";
import type { WorkspaceRoleDto } from "../../../shared/contracts";
import { PrismaService } from "../prisma/prisma.service";

export type PolicyAction =
  | "workspace:read"
  | "workspace:manage_members"
  | "workspace:delete"
  | "agent_token:manage"
  | "board:read"
  | "board:create"
  | "board:update"
  | "board:delete"
  | "board:import"
  | "task:read"
  | "task:claim"
  | "task:comment"
  | "task:submit_review"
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
  /**
   * Workspace ceiling for workspace-scoped agent tokens. An agent token issued
   * for one workspace can never access another workspace.
   */
  workspaceId?: string;
  agentTokenId?: string;
}

const VIEWER_PERMISSIONS: ReadonlySet<PolicyAction> = new Set([
  "workspace:read",
  "agent_token:manage",
  "board:read",
  "task:read",
  "activity:read",
]);

const EDITOR_PERMISSIONS: ReadonlySet<PolicyAction> = new Set([
  ...VIEWER_PERMISSIONS,
  "board:create",
  "board:update",
  "board:import",
  "task:claim",
  "task:comment",
  "task:submit_review",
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
      agentScopes
        ? `Token scopes or role "${fromPrismaRole(role)}" do not permit "${action}".`
        : `Role "${fromPrismaRole(role)}" is not permitted to perform "${action}".`,
    );
  }
}

/**
 * Human-review boundary enforced centrally in backend policies:
 * no agent token or generic task mutation by an agent may place a task in DONE.
 */
export function assertColumnTransitionAllowed(
  actor: AuthenticatedActor,
  targetCategory: WorkflowCategory,
): void {
  if (
    actor.actorType === ActorType.AGENT &&
    targetCategory === WorkflowCategory.DONE
  ) {
    throw new ForbiddenException(
      "Agents cannot move or create tasks in Done. Submit the task for human review instead.",
    );
  }
}

export function assertHumanActor(actor: AuthenticatedActor): void {
  if (actor.actorType !== ActorType.USER) {
    throw new ForbiddenException(
      "This action requires a human user session and cannot be performed with an agent token.",
    );
  }
}

@Injectable()
export class AccessPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  async resolveDefaultWorkspaceId(actor: AuthenticatedActor): Promise<string> {
    if (actor.workspaceId) {
      return actor.workspaceId;
    }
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
    if (actor.workspaceId && actor.workspaceId !== workspaceId) {
      throw new NotFoundException(`Workspace "${workspaceId}" was not found.`);
    }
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
    if (actor.workspaceId && actor.workspaceId !== board.workspaceId) {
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
    if (actor.workspaceId && actor.workspaceId !== task.board.workspaceId) {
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
