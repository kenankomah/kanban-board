import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  applySprintProposalInputSchema,
  createSprintProposalInputSchema,
  generateBoardSummaryInputSchema,
  updateSummaryScheduleInputSchema,
  validateSprintProposalSubsetInputSchema,
  type ApplySprintProposalInput,
  type CreateSprintProposalInput,
  type GenerateBoardSummaryInput,
  type UpdateSummaryScheduleInput,
  type ValidateSprintProposalSubsetInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { PlannerService } from "./planner.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class PlannerController {
  constructor(private readonly planner: PlannerService) {}

  @Get("boards/:boardId/sprint-proposals")
  listSprintProposals(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.planner.listSprintProposals(req.actor, boardId);
  }

  @Post("boards/:boardId/sprint-proposals")
  @HttpCode(HttpStatus.CREATED)
  createSprintProposal(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(createSprintProposalInputSchema))
    body: CreateSprintProposalInput,
  ) {
    return this.planner.createSprintProposal(req.actor, boardId, body);
  }

  @Post("boards/:boardId/sprint-proposals/:proposalId/validate")
  @HttpCode(HttpStatus.OK)
  validateProposalSubset(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Param("proposalId") proposalId: string,
    @Body(new ZodValidationPipe(validateSprintProposalSubsetInputSchema))
    body: ValidateSprintProposalSubsetInput,
  ) {
    return this.planner.validateProposalSubset(
      req.actor,
      boardId,
      proposalId,
      body,
    );
  }

  @Post("boards/:boardId/sprint-proposals/:proposalId/apply")
  @HttpCode(HttpStatus.OK)
  applySprintProposal(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Param("proposalId") proposalId: string,
    @Body(new ZodValidationPipe(applySprintProposalInputSchema))
    body: ApplySprintProposalInput,
  ) {
    return this.planner.applySprintProposal(
      req.actor,
      boardId,
      proposalId,
      body,
    );
  }

  @Post("boards/:boardId/sprint-proposals/:proposalId/reject")
  @HttpCode(HttpStatus.OK)
  rejectSprintProposal(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Param("proposalId") proposalId: string,
  ) {
    return this.planner.rejectSprintProposal(req.actor, boardId, proposalId);
  }

  @Get("boards/:boardId/summaries")
  listBoardSummaries(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.planner.listBoardSummaries(req.actor, boardId);
  }

  @Post("boards/:boardId/summaries/generate")
  @HttpCode(HttpStatus.CREATED)
  generateBoardSummary(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(generateBoardSummaryInputSchema))
    body: GenerateBoardSummaryInput,
  ) {
    return this.planner.generateBoardSummary(req.actor, boardId, body.kind);
  }

  @Patch("boards/:boardId/summaries/schedule")
  updateSummarySchedule(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(updateSummaryScheduleInputSchema))
    body: UpdateSummaryScheduleInput,
  ) {
    return this.planner.updateSummarySchedule(req.actor, boardId, body);
  }
}
