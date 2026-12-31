import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { WorkspaceRole } from "@prisma/client";
import type {
  AcceptInvitationInput,
  AcceptInvitationResponse,
  ActivityListResponse,
  AgentScopeDto,
  AgentTokenDto,
  CreateAgentTokenInput,
  CreateAgentTokenResponse,
  CreateInvitationInput,
  CreateInvitationResponse,
  CreateWorkspaceInput,
  InvitationDto,
  MemberDto,
  UpdateMemberRoleInput,
  WorkspaceSummaryDto,
} from "../../../shared/contracts";
import { ActivityService } from "../activity/activity.service";
import { AuthService } from "../auth/auth.service";
import { RealtimeService } from "../realtime/realtime.service";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  normalizeEmail,
} from "../auth/crypto.util";
import {
  AccessPolicyService,
  assertHumanActor,
  canPerform,
  fromPrismaRole,
  toPrismaRole,
  type AuthenticatedActor,
  type PolicyAction,
} from "../auth/policies";
import { PrismaService } from "../prisma/prisma.service";

function makeSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = generateOpaqueToken(4).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${base || "workspace"}-${suffix || Date.now().toString(36)}`;
}

function serializeInvitation(inv: {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  invitedBy: { name: string };
}): InvitationDto {
  const now = Date.now();
  let status: InvitationDto["status"] = "pending";
  if (inv.revokedAt) status = "revoked";
  else if (inv.acceptedAt) status = "accepted";
  else if (inv.expiresAt.getTime() <= now) status = "expired";

  return {
    id: inv.id,
    workspaceId: inv.workspaceId,
    email: inv.email,
    role: fromPrismaRole(inv.role),
    invitedByName: inv.invitedBy.name,
    expiresAt: inv.expiresAt.toISOString(),
    acceptedAt: inv.acceptedAt?.toISOString() ?? null,
    revokedAt: inv.revokedAt?.toISOString() ?? null,
    createdAt: inv.createdAt.toISOString(),
    status,
  };
}

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly policy: AccessPolicyService,
    private readonly activity: ActivityService,
    private readonly realtime: RealtimeService,
  ) {}

  listWorkspaces(actor: AuthenticatedActor): Promise<WorkspaceSummaryDto[]> {
    return this.authService.listUserWorkspaces(actor.id);
  }

  async createWorkspace(
    actor: AuthenticatedActor,
    input: CreateWorkspaceInput,
  ): Promise<WorkspaceSummaryDto> {
    const name = input.name.trim();
    const workspace = await this.prisma.$transaction(async (tx) => {
      const created = await tx.workspace.create({
        data: {
          slug: makeSlug(name),
          name,
          memberships: {
            create: {
              userId: actor.id,
              role: WorkspaceRole.OWNER,
            },
          },
        },
      });

      await this.activity.record(tx, {
        workspaceId: created.id,
        actor,
        entityType: "workspace",
        entityId: created.id,
        action: "workspace.created",
        changes: { name: created.name },
      });

      return created;
    });

    return {
      id: workspace.id,
      slug: workspace.slug,
      name: workspace.name,
      role: "owner",
      boardCount: 0,
    };
  }

  async listMembers(
    actor: AuthenticatedActor,
    workspaceId: string,
  ): Promise<MemberDto[]> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:read",
    );

    const members = await this.prisma.membership.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "asc" },
      include: {
        user: { select: { id: true, email: true, name: true } },
      },
    });

    return members.map((m) => ({
      userId: m.user.id,
      email: m.user.email,
      name: m.user.name,
      role: fromPrismaRole(m.role),
      joinedAt: m.createdAt.toISOString(),
    }));
  }

  async updateMemberRole(
    actor: AuthenticatedActor,
    workspaceId: string,
    targetUserId: string,
    input: UpdateMemberRoleInput,
  ): Promise<MemberDto> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:manage_members",
    );

    const nextRole = toPrismaRole(input.role);

    const result = await this.prisma.$transaction(async (tx) => {
      const membership = await tx.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
        include: { user: { select: { id: true, email: true, name: true } } },
      });
      if (!membership) {
        throw new NotFoundException("Workspace member was not found.");
      }

      if (
        membership.role === WorkspaceRole.OWNER &&
        nextRole !== WorkspaceRole.OWNER
      ) {
        const ownerCount = await tx.membership.count({
          where: { workspaceId, role: WorkspaceRole.OWNER },
        });
        if (ownerCount <= 1) {
          throw new BadRequestException(
            "A workspace must keep at least one owner.",
          );
        }
      }

      const updated = await tx.membership.update({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
        data: { role: nextRole },
        include: { user: { select: { id: true, email: true, name: true } } },
      });

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "membership",
        entityId: updated.id,
        action: "membership.role_updated",
        changes: {
          targetEmail: updated.user.email,
          from: fromPrismaRole(membership.role),
          to: fromPrismaRole(updated.role),
        },
      });

      return {
        userId: updated.user.id,
        email: updated.user.email,
        name: updated.user.name,
        role: fromPrismaRole(updated.role),
        joinedAt: updated.createdAt.toISOString(),
      };
    });

    this.realtime.notifyUserRoleChanged(
      workspaceId,
      targetUserId,
      result.role,
    );
    return result;
  }

  async removeMember(
    actor: AuthenticatedActor,
    workspaceId: string,
    targetUserId: string,
  ): Promise<{ removedUserId: string }> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:manage_members",
    );

    await this.prisma.$transaction(async (tx) => {
      const membership = await tx.membership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
        include: { user: { select: { email: true } } },
      });
      if (!membership) {
        throw new NotFoundException("Workspace member was not found.");
      }

      if (membership.role === WorkspaceRole.OWNER) {
        const ownerCount = await tx.membership.count({
          where: { workspaceId, role: WorkspaceRole.OWNER },
        });
        if (ownerCount <= 1) {
          throw new BadRequestException(
            "Cannot remove the last owner of a workspace.",
          );
        }
      }

      await tx.membership.delete({
        where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
      });

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "membership",
        entityId: membership.id,
        action: "membership.revoked",
        changes: {
          targetEmail: membership.user.email,
          previousRole: fromPrismaRole(membership.role),
        },
      });
    });

    await this.realtime.revokeUserWorkspaceAccess(workspaceId, targetUserId);
    return { removedUserId: targetUserId };
  }

  async listInvitations(
    actor: AuthenticatedActor,
    workspaceId: string,
  ): Promise<InvitationDto[]> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:manage_members",
    );

    const invitations = await this.prisma.invitation.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      include: { invitedBy: { select: { name: true } } },
    });

    return invitations.map(serializeInvitation);
  }

  async createInvitation(
    actor: AuthenticatedActor,
    workspaceId: string,
    input: CreateInvitationInput,
  ): Promise<CreateInvitationResponse> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:manage_members",
    );

    const email = normalizeEmail(input.email);
    const rawToken = generateOpaqueToken(24);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(
      Date.now() + Math.round(input.expiresInHours * 60 * 60 * 1000),
    );
    const role = toPrismaRole(input.role);

    const invitation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.invitation.create({
        data: {
          workspaceId,
          email,
          role,
          tokenHash,
          invitedByUserId: actor.id,
          expiresAt,
        },
        include: { invitedBy: { select: { name: true } } },
      });

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "invitation",
        entityId: created.id,
        action: "invitation.created",
        changes: {
          email,
          role: input.role,
          expiresAt: expiresAt.toISOString(),
        },
      });

      return created;
    });

    return {
      invitation: serializeInvitation(invitation),
      token: rawToken,
    };
  }

  async revokeInvitation(
    actor: AuthenticatedActor,
    workspaceId: string,
    invitationId: string,
  ): Promise<{ revokedId: string }> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "workspace:manage_members",
    );

    await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: { id: invitationId, workspaceId },
      });
      if (!invitation) {
        throw new NotFoundException("Invitation was not found.");
      }

      if (invitation.acceptedAt) {
        throw new BadRequestException(
          "An accepted invitation cannot be revoked.",
        );
      }

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { revokedAt: new Date() },
      });

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "invitation",
        entityId: invitation.id,
        action: "invitation.revoked",
        changes: { email: invitation.email },
      });
    });

    return { revokedId: invitationId };
  }

  async acceptInvitation(
    actor: AuthenticatedActor,
    input: AcceptInvitationInput,
  ): Promise<AcceptInvitationResponse> {
    const tokenHash = hashOpaqueToken(input.token.trim());
    const now = new Date();

    const summary = await this.prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash },
        include: {
          workspace: {
            include: { _count: { select: { boards: true } } },
          },
        },
      });

      if (!invitation) {
        throw new NotFoundException("Invitation token is invalid.");
      }
      if (invitation.revokedAt) {
        throw new GoneException("This invitation has been revoked.");
      }
      if (invitation.acceptedAt) {
        throw new GoneException("This invitation has already been used.");
      }
      if (invitation.expiresAt.getTime() <= now.getTime()) {
        throw new GoneException("This invitation has expired.");
      }
      if (normalizeEmail(invitation.email) !== normalizeEmail(actor.email)) {
        throw new ForbiddenException(
          "This invitation was issued for a different email address.",
        );
      }

      // Conditional update ensures single-use semantics even under concurrent accepts.
      const claimed = await tx.invitation.updateMany({
        where: {
          id: invitation.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now },
      });
      if (claimed.count === 0) {
        throw new GoneException(
          "This invitation is no longer available to accept.",
        );
      }

      const membership = await tx.membership.upsert({
        where: {
          workspaceId_userId: {
            workspaceId: invitation.workspaceId,
            userId: actor.id,
          },
        },
        update: { role: invitation.role },
        create: {
          workspaceId: invitation.workspaceId,
          userId: actor.id,
          role: invitation.role,
        },
      });

      await this.activity.record(tx, {
        workspaceId: invitation.workspaceId,
        actor,
        entityType: "invitation",
        entityId: invitation.id,
        action: "invitation.accepted",
        changes: {
          email: actor.email,
          role: fromPrismaRole(membership.role),
        },
      });

      return {
        id: invitation.workspace.id,
        slug: invitation.workspace.slug,
        name: invitation.workspace.name,
        role: fromPrismaRole(membership.role),
        boardCount: invitation.workspace._count.boards,
      };
    });

    return { workspace: summary };
  }

  async listWorkspaceActivity(
    actor: AuthenticatedActor,
    workspaceId: string,
    limit?: number,
  ): Promise<ActivityListResponse> {
    await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "activity:read",
    );
    const events = await this.activity.listWorkspaceEvents(workspaceId, limit);
    return { events };
  }

  private serializeAgentToken(token: {
    id: string;
    workspaceId: string;
    userId: string;
    name: string;
    tokenPrefix: string;
    scopes: string[];
    expiresAt: Date | null;
    revokedAt: Date | null;
    lastUsedAt: Date | null;
    createdAt: Date;
    user: { name: string };
  }): AgentTokenDto {
    let status: AgentTokenDto["status"] = "active";
    if (token.revokedAt) status = "revoked";
    else if (token.expiresAt && token.expiresAt.getTime() <= Date.now()) {
      status = "expired";
    }
    return {
      id: token.id,
      workspaceId: token.workspaceId,
      userId: token.userId,
      ownerName: token.user.name,
      name: token.name,
      tokenPrefix: token.tokenPrefix,
      scopes: token.scopes as AgentScopeDto[],
      expiresAt: token.expiresAt ? token.expiresAt.toISOString() : null,
      revokedAt: token.revokedAt ? token.revokedAt.toISOString() : null,
      lastUsedAt: token.lastUsedAt ? token.lastUsedAt.toISOString() : null,
      createdAt: token.createdAt.toISOString(),
      status,
    };
  }

  async listAgentTokens(
    actor: AuthenticatedActor,
    workspaceId: string,
  ): Promise<AgentTokenDto[]> {
    assertHumanActor(actor);
    const { role } = await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "agent_token:manage",
    );

    const rows = await this.prisma.agentToken.findMany({
      where:
        role === WorkspaceRole.OWNER
          ? { workspaceId }
          : { workspaceId, userId: actor.id },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { name: true } } },
    });

    return rows.map((row) => this.serializeAgentToken(row));
  }

  async createAgentToken(
    actor: AuthenticatedActor,
    workspaceId: string,
    input: CreateAgentTokenInput,
  ): Promise<CreateAgentTokenResponse> {
    assertHumanActor(actor);
    const { role } = await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "agent_token:manage",
    );

    const uniqueScopes = Array.from(new Set(input.scopes));
    for (const scope of uniqueScopes) {
      if (!canPerform(role, scope as PolicyAction)) {
        throw new ForbiddenException(
          `Cannot grant scope "${scope}" because your role "${fromPrismaRole(role)}" does not include it.`,
        );
      }
    }

    const rawToken = `folio_pat_${generateOpaqueToken(24)}`;
    const tokenPrefix = rawToken.slice(0, 16);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt =
      input.expiresInDays !== undefined && input.expiresInDays !== null
        ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
        : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const tokenRow = await tx.agentToken.create({
        data: {
          workspaceId,
          userId: actor.id,
          name: input.name.trim(),
          tokenPrefix,
          tokenHash,
          scopes: uniqueScopes,
          expiresAt,
        },
        include: { user: { select: { name: true } } },
      });

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "agent_token",
        entityId: tokenRow.id,
        action: "agent_token.created",
        changes: {
          name: tokenRow.name,
          tokenPrefix,
          scopes: uniqueScopes,
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        },
      });

      return tokenRow;
    });

    return {
      agentToken: this.serializeAgentToken(created),
      token: rawToken,
    };
  }

  async revokeAgentToken(
    actor: AuthenticatedActor,
    workspaceId: string,
    tokenId: string,
  ): Promise<{ revokedId: string }> {
    assertHumanActor(actor);
    const { role } = await this.policy.requireWorkspaceAccess(
      actor,
      workspaceId,
      "agent_token:manage",
    );

    await this.prisma.$transaction(async (tx) => {
      const tokenRow = await tx.agentToken.findFirst({
        where: { id: tokenId, workspaceId },
      });
      if (!tokenRow) {
        throw new NotFoundException(`Agent token "${tokenId}" was not found.`);
      }
      if (role !== WorkspaceRole.OWNER && tokenRow.userId !== actor.id) {
        throw new ForbiddenException(
          "You can only revoke your own agent tokens.",
        );
      }

      if (!tokenRow.revokedAt) {
        await tx.agentToken.update({
          where: { id: tokenRow.id },
          data: { revokedAt: new Date() },
        });
      }

      await this.activity.record(tx, {
        workspaceId,
        actor,
        entityType: "agent_token",
        entityId: tokenRow.id,
        action: "agent_token.revoked",
        changes: {
          name: tokenRow.name,
          tokenPrefix: tokenRow.tokenPrefix,
        },
      });
    });

    await this.realtime.revokeAgentTokenSockets(tokenId);
    return { revokedId: tokenId };
  }
}
