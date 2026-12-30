import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  briefProposalInputSchema,
  commitBriefBoardInputSchema,
  refineTaskInputSchema,
  validateBriefDraftInputSchema,
  type BriefProposalInput,
  type CommitBriefBoardInput,
  type RefineTaskInput,
  type ValidateBriefDraftInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AiService } from "./ai.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Post("tasks/:taskId/refine")
  @HttpCode(HttpStatus.OK)
  refineTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(refineTaskInputSchema)) body: RefineTaskInput,
  ) {
    return this.ai.refineTask(req.actor, taskId, body);
  }

  @Post("ai/brief/propose")
  @HttpCode(HttpStatus.OK)
  proposeBoardFromBrief(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(briefProposalInputSchema))
    body: BriefProposalInput,
  ) {
    return this.ai.proposeBoardFromBrief(req.actor, body);
  }

  @Post("ai/brief/validate")
  @HttpCode(HttpStatus.OK)
  validateBriefDraft(
    @Body(new ZodValidationPipe(validateBriefDraftInputSchema))
    body: ValidateBriefDraftInput,
  ) {
    return this.ai.validateDraft(body);
  }

  @Post("ai/brief/commit")
  @HttpCode(HttpStatus.CREATED)
  commitBriefBoard(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(commitBriefBoardInputSchema))
    body: CommitBriefBoardInput,
  ) {
    return this.ai.commitBriefBoard(req.actor, body);
  }

  @Get("workspaces/:workspaceId/ai/runs")
  listAiRuns(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Query("limit") limit?: string,
  ) {
    const parsed = limit ? Number.parseInt(limit, 10) : 30;
    return this.ai.listAiRuns(
      req.actor,
      workspaceId,
      Number.isFinite(parsed) ? parsed : 30,
    );
  }
}
