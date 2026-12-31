import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  upsertGitHubRepoLinkInputSchema,
  type UpsertGitHubRepoLinkInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { GitHubService } from "./github.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class GitHubController {
  constructor(private readonly github: GitHubService) {}

  @Get("boards/:boardId/github")
  getBoardIntegration(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.github.getBoardIntegration(req.actor, boardId);
  }

  @Put("boards/:boardId/github")
  upsertBoardRepoLink(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(upsertGitHubRepoLinkInputSchema))
    body: UpsertGitHubRepoLinkInput,
  ) {
    return this.github.upsertBoardRepoLink(req.actor, boardId, body);
  }

  @Delete("boards/:boardId/github")
  deleteBoardRepoLink(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.github.deleteBoardRepoLink(req.actor, boardId);
  }

  @Get("tasks/:taskId/github")
  getTaskGitHubActivity(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
  ) {
    return this.github.getTaskGitHubActivity(req.actor, taskId);
  }

  @Post("boards/:boardId/github/jobs/process")
  @HttpCode(HttpStatus.OK)
  processBoardDiffJobs(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.github.processBoardDiffJobs(req.actor, boardId);
  }
}
