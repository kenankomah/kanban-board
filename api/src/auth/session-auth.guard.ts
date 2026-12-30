import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ActorType } from "@prisma/client";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { hashOpaqueToken } from "./crypto.util";
import type { AuthenticatedActor, PolicyAction } from "./policies";

export const SESSION_COOKIE_NAME = "kanban_session";

export interface AuthenticatedRequest extends Request {
  actor: AuthenticatedActor;
  sessionId: string;
}

export function readCookie(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      const value = part.slice(eq + 1).trim();
      return value ? decodeURIComponent(value) : null;
    }
  }
  return null;
}

function readBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  return match?.[1]?.trim() || null;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    // 1. Scoped revocable AgentToken via Authorization: Bearer <token>
    const bearer = readBearerToken(request.headers.authorization);
    if (bearer) {
      const tokenHash = hashOpaqueToken(bearer);
      const agentToken = await this.prisma.agentToken.findUnique({
        where: { tokenHash },
        include: {
          user: {
            select: { id: true, email: true, name: true },
          },
        },
      });

      if (
        !agentToken ||
        agentToken.revokedAt !== null ||
        (agentToken.expiresAt !== null &&
          agentToken.expiresAt.getTime() <= Date.now())
      ) {
        throw new UnauthorizedException(
          "Agent token is invalid, revoked, or expired.",
        );
      }

      // Best-effort lastUsedAt stamp without blocking request latency on errors
      void this.prisma.agentToken
        .update({
          where: { id: agentToken.id },
          data: { lastUsedAt: new Date() },
        })
        .catch(() => undefined);

      request.sessionId = `agent:${agentToken.id}`;
      request.actor = {
        id: agentToken.user.id,
        email: agentToken.user.email,
        name: agentToken.name,
        actorType: ActorType.AGENT,
        agentScopes: new Set(agentToken.scopes as PolicyAction[]),
        workspaceId: agentToken.workspaceId,
        agentTokenId: agentToken.id,
      };
      return true;
    }

    // 2. Human browser session via HttpOnly cookie
    const rawToken = readCookie(request.headers.cookie, SESSION_COOKIE_NAME);
    if (!rawToken) {
      throw new UnauthorizedException("Authentication is required.");
    }

    const tokenHash = hashOpaqueToken(rawToken);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: { id: true, email: true, name: true },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now()
    ) {
      throw new UnauthorizedException("Session is invalid or expired.");
    }

    request.sessionId = session.id;
    request.actor = {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      actorType: ActorType.USER,
    };
    return true;
  }
}
