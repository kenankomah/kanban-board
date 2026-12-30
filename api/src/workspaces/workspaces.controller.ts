import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  acceptInvitationInputSchema,
  createAgentTokenInputSchema,
  createInvitationInputSchema,
  createWorkspaceInputSchema,
  updateMemberRoleInputSchema,
  type AcceptInvitationInput,
  type CreateAgentTokenInput,
  type CreateInvitationInput,
  type CreateWorkspaceInput,
  type UpdateMemberRoleInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { WorkspacesService } from "./workspaces.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get("workspaces")
  listWorkspaces(@Req() req: AuthenticatedRequest) {
    return this.workspacesService.listWorkspaces(req.actor);
  }

  @Post("workspaces")
  createWorkspace(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createWorkspaceInputSchema))
    body: CreateWorkspaceInput,
  ) {
    return this.workspacesService.createWorkspace(req.actor, body);
  }

  @Get("workspaces/:workspaceId/members")
  listMembers(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
  ) {
    return this.workspacesService.listMembers(req.actor, workspaceId);
  }

  @Patch("workspaces/:workspaceId/members/:userId")
  updateMemberRole(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Param("userId") userId: string,
    @Body(new ZodValidationPipe(updateMemberRoleInputSchema))
    body: UpdateMemberRoleInput,
  ) {
    return this.workspacesService.updateMemberRole(
      req.actor,
      workspaceId,
      userId,
      body,
    );
  }

  @Delete("workspaces/:workspaceId/members/:userId")
  removeMember(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Param("userId") userId: string,
  ) {
    return this.workspacesService.removeMember(req.actor, workspaceId, userId);
  }

  @Get("workspaces/:workspaceId/invitations")
  listInvitations(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
  ) {
    return this.workspacesService.listInvitations(req.actor, workspaceId);
  }

  @Post("workspaces/:workspaceId/invitations")
  createInvitation(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Body(new ZodValidationPipe(createInvitationInputSchema))
    body: CreateInvitationInput,
  ) {
    return this.workspacesService.createInvitation(
      req.actor,
      workspaceId,
      body,
    );
  }

  @Delete("workspaces/:workspaceId/invitations/:invitationId")
  revokeInvitation(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Param("invitationId") invitationId: string,
  ) {
    return this.workspacesService.revokeInvitation(
      req.actor,
      workspaceId,
      invitationId,
    );
  }

  @Post("invitations/accept")
  @HttpCode(HttpStatus.OK)
  acceptInvitation(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(acceptInvitationInputSchema))
    body: AcceptInvitationInput,
  ) {
    return this.workspacesService.acceptInvitation(req.actor, body);
  }

  @Get("workspaces/:workspaceId/activity")
  listWorkspaceActivity(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Query("limit") limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.workspacesService.listWorkspaceActivity(
      req.actor,
      workspaceId,
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    );
  }

  @Get("workspaces/:workspaceId/agent-tokens")
  listAgentTokens(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
  ) {
    return this.workspacesService.listAgentTokens(req.actor, workspaceId);
  }

  @Post("workspaces/:workspaceId/agent-tokens")
  createAgentToken(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Body(new ZodValidationPipe(createAgentTokenInputSchema))
    body: CreateAgentTokenInput,
  ) {
    return this.workspacesService.createAgentToken(
      req.actor,
      workspaceId,
      body,
    );
  }

  @Delete("workspaces/:workspaceId/agent-tokens/:tokenId")
  revokeAgentToken(
    @Req() req: AuthenticatedRequest,
    @Param("workspaceId") workspaceId: string,
    @Param("tokenId") tokenId: string,
  ) {
    return this.workspacesService.revokeAgentToken(
      req.actor,
      workspaceId,
      tokenId,
    );
  }
}
