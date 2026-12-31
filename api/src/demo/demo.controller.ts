import {
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { WorkspaceRole } from "@prisma/client";
import { seedDemoWorkspace } from "../../prisma/seed";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { PrismaService } from "../prisma/prisma.service";

/**
 * Resets ONLY the isolated demo sandbox workspace (`LOCAL_DEMO_WORKSPACE_SLUG`)
 * back to its clean starter boards when demo mode is enabled and the caller is
 * an OWNER of that demo workspace. Never touches any other user or workspace.
 */
@Controller("demo")
@UseGuards(SessionAuthGuard)
export class DemoController {
  constructor(private readonly prisma: PrismaService) {}

  @Post("reset")
  @HttpCode(HttpStatus.OK)
  async resetDemoWorkspace(@Req() req: AuthenticatedRequest) {
    if (process.env.LOCAL_DEMO_ENABLED === "false") {
      throw new ForbiddenException(
        "Demo workspace reset is disabled in this environment.",
      );
    }

    const demoSlug = process.env.LOCAL_DEMO_WORKSPACE_SLUG ?? "demo-local";
    const workspace = await this.prisma.workspace.findUnique({
      where: { slug: demoSlug },
      select: { id: true, slug: true, name: true },
    });

    if (!workspace) {
      throw new ForbiddenException(
        `Isolated demo workspace "${demoSlug}" does not exist.`,
      );
    }

    const membership = await this.prisma.membership.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: workspace.id,
          userId: req.actor.id,
        },
      },
      select: { role: true },
    });

    if (!membership || membership.role !== WorkspaceRole.OWNER) {
      throw new ForbiddenException(
        "Only an owner of the isolated demo workspace can reset demo boards.",
      );
    }

    const result = await seedDemoWorkspace(this.prisma, {
      reset: true,
      slug: demoSlug,
    });

    return {
      ok: true,
      workspaceId: result.workspace.id,
      workspaceSlug: result.workspace.slug,
      seededBoards: result.seededBoards,
    };
  }
}
