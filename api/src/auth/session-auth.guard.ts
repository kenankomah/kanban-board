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
import type { AuthenticatedActor } from "./policies";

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

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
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
