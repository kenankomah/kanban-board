import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { WorkspaceRole } from "@prisma/client";
import type { Response } from "express";
import type {
  AuthSessionResponse,
  LoginInput,
  RegisterInput,
  WorkspaceSummaryDto,
} from "../../../shared/contracts";
import { PrismaService } from "../prisma/prisma.service";
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  normalizeEmail,
  verifyPassword,
} from "./crypto.util";
import type { GoogleVerifiedProfile } from "./google-oauth.service";
import { fromPrismaRole } from "./policies";
import { SESSION_COOKIE_NAME } from "./session-auth.guard";

const DEFAULT_SESSION_TTL_DAYS = 7;

function sessionTtlMs(): number {
  const days = Number(process.env.SESSION_TTL_DAYS ?? DEFAULT_SESSION_TTL_DAYS);
  return (Number.isFinite(days) && days > 0 ? days : DEFAULT_SESSION_TTL_DAYS) *
    24 *
    60 *
    60 *
    1000;
}

function makeWorkspaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = generateOpaqueToken(4).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${base || "workspace"}-${suffix || Date.now().toString(36)}`;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  setSessionCookie(res: Response, rawToken: string, expiresAt: Date): void {
    const secure = process.env.SESSION_COOKIE_SECURE === "true";
    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      expires: expiresAt,
    });
  }

  clearSessionCookie(res: Response): void {
    const secure = process.env.SESSION_COOKIE_SECURE === "true";
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
    });
  }

  async listUserWorkspaces(userId: string): Promise<WorkspaceSummaryDto[]> {
    const memberships = await this.prisma.membership.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      include: {
        workspace: {
          include: {
            _count: { select: { boards: true } },
          },
        },
      },
    });

    return memberships.map((m) => ({
      id: m.workspace.id,
      slug: m.workspace.slug,
      name: m.workspace.name,
      role: fromPrismaRole(m.role),
      boardCount: m.workspace._count.boards,
    }));
  }

  async register(
    input: RegisterInput,
    res: Response,
  ): Promise<AuthSessionResponse> {
    const email = normalizeEmail(input.email);
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        "An account with this email address already exists.",
      );
    }

    const passwordHash = hashPassword(input.password);
    const workspaceName =
      input.workspaceName?.trim() || `${input.name.trim()}'s Workspace`;
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + sessionTtlMs());

    const user = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          email,
          name: input.name.trim(),
          passwordHash,
        },
        select: { id: true, email: true, name: true },
      });

      const workspace = await tx.workspace.create({
        data: {
          slug: makeWorkspaceSlug(workspaceName),
          name: workspaceName,
          memberships: {
            create: {
              userId: createdUser.id,
              role: WorkspaceRole.OWNER,
            },
          },
        },
      });

      await tx.session.create({
        data: {
          userId: createdUser.id,
          tokenHash,
          expiresAt,
        },
      });

      await tx.activityEvent.create({
        data: {
          workspaceId: workspace.id,
          actorUserId: createdUser.id,
          actorLabel: `${createdUser.name} (${createdUser.email})`,
          entityType: "workspace",
          entityId: workspace.id,
          action: "workspace.created",
          changes: { name: workspace.name },
        },
      });

      return createdUser;
    });

    this.setSessionCookie(res, rawToken, expiresAt);
    const workspaces = await this.listUserWorkspaces(user.id);
    return { user, workspaces };
  }

  async login(
    input: LoginInput,
    res: Response,
  ): Promise<AuthSessionResponse> {
    const email = normalizeEmail(input.email);
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, passwordHash: true },
    });

    if (!user || !user.passwordHash || !verifyPassword(input.password, user.passwordHash)) {
      throw new UnauthorizedException("Invalid email or password.");
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + sessionTtlMs());

    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });

    this.setSessionCookie(res, rawToken, expiresAt);
    const workspaces = await this.listUserWorkspaces(user.id);
    return {
      user: { id: user.id, email: user.email, name: user.name },
      workspaces,
    };
  }

  async authenticateWithGoogle(
    profile: GoogleVerifiedProfile,
    options: { workspaceName?: string },
    res: Response,
  ): Promise<AuthSessionResponse> {
    if (!profile.emailVerified) {
      throw new UnauthorizedException(
        "Your Google email address must be verified to continue.",
      );
    }

    const email = normalizeEmail(profile.email);
    const googleId = profile.googleId.trim();
    if (!email || !googleId) {
      throw new UnauthorizedException("Incomplete Google profile.");
    }
    const displayName =
      profile.name.trim().slice(0, 120) || email.split("@")[0] || "Google User";

    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);
    const expiresAt = new Date(Date.now() + sessionTtlMs());

    const user = await this.prisma.$transaction(async (tx) => {
      const existingByGoogleId = await tx.user.findUnique({
        where: { googleId },
        select: { id: true, email: true, name: true },
      });

      if (existingByGoogleId) {
        await tx.session.create({
          data: {
            userId: existingByGoogleId.id,
            tokenHash,
            expiresAt,
          },
        });
        return existingByGoogleId;
      }

      const existingByEmail = await tx.user.findUnique({
        where: { email },
        select: { id: true, email: true, name: true, googleId: true },
      });

      if (existingByEmail) {
        if (existingByEmail.googleId && existingByEmail.googleId !== googleId) {
          throw new ConflictException(
            "This email address is already linked to another Google account.",
          );
        }

        const linkedUser = await tx.user.update({
          where: { id: existingByEmail.id },
          data: { googleId },
          select: { id: true, email: true, name: true },
        });

        await tx.session.create({
          data: {
            userId: linkedUser.id,
            tokenHash,
            expiresAt,
          },
        });
        return linkedUser;
      }

      const workspaceName =
        options.workspaceName?.trim().slice(0, 120) ||
        `${displayName}'s Workspace`;

      const createdUser = await tx.user.create({
        data: {
          email,
          name: displayName,
          googleId,
          passwordHash: null,
        },
        select: { id: true, email: true, name: true },
      });

      const workspace = await tx.workspace.create({
        data: {
          slug: makeWorkspaceSlug(workspaceName),
          name: workspaceName,
          memberships: {
            create: {
              userId: createdUser.id,
              role: WorkspaceRole.OWNER,
            },
          },
        },
      });

      await tx.session.create({
        data: {
          userId: createdUser.id,
          tokenHash,
          expiresAt,
        },
      });

      await tx.activityEvent.create({
        data: {
          workspaceId: workspace.id,
          actorUserId: createdUser.id,
          actorLabel: `${createdUser.name} (${createdUser.email})`,
          entityType: "workspace",
          entityId: workspace.id,
          action: "workspace.created",
          changes: { name: workspace.name, authProvider: "google" },
        },
      });

      return createdUser;
    });

    this.setSessionCookie(res, rawToken, expiresAt);
    const workspaces = await this.listUserWorkspaces(user.id);
    return { user, workspaces };
  }

  async logout(sessionId: string, res: Response): Promise<{ ok: true }> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    this.clearSessionCookie(res);
    return { ok: true };
  }

  async me(user: {
    id: string;
    email: string;
    name: string;
  }): Promise<AuthSessionResponse> {
    const workspaces = await this.listUserWorkspaces(user.id);
    return { user, workspaces };
  }
}
