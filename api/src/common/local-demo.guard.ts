import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";

export interface DemoWorkspaceRequest extends Request {
  workspace: {
    id: string;
    slug: string;
    name: string;
  };
}

/**
 * Phase 1 local-only demo workspace guard.
 * Replaced by real user session authentication and membership policies in Phase 2.
 */
@Injectable()
export class LocalDemoGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.LOCAL_DEMO_ENABLED === "false") {
      throw new ForbiddenException(
        "Local demo mode is disabled. Authentication is required.",
      );
    }

    const slug = process.env.LOCAL_DEMO_WORKSPACE_SLUG ?? "demo-local";
    const workspace = await this.prisma.workspace.upsert({
      where: { slug },
      update: {},
      create: {
        slug,
        name: "Local Demo Workspace",
      },
      select: { id: true, slug: true, name: true },
    });

    const request = context.switchToHttp().getRequest<DemoWorkspaceRequest>();
    request.workspace = workspace;
    return true;
  }
}
