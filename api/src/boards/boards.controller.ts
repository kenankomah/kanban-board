import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  createBoardInputSchema,
  importBoardsInputSchema,
  updateBoardInputSchema,
  type CreateBoardInput,
  type ImportBoardsInput,
  type UpdateBoardInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { BoardsService } from "./boards.service";

@Controller("boards")
@UseGuards(SessionAuthGuard)
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}

  @Get()
  listBoards(
    @Req() req: AuthenticatedRequest,
    @Query("workspaceId") workspaceId?: string,
  ) {
    return this.boardsService.listBoards(req.actor, workspaceId);
  }

  @Get(":boardId")
  getBoard(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.boardsService.getBoard(req.actor, boardId);
  }

  @Get(":boardId/activity")
  listBoardActivity(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Query("limit") limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.boardsService.listBoardActivity(
      req.actor,
      boardId,
      Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    );
  }

  @Post()
  createBoard(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(createBoardInputSchema))
    body: CreateBoardInput,
  ) {
    return this.boardsService.createBoard(req.actor, body);
  }

  @Post("import")
  importBoards(
    @Req() req: AuthenticatedRequest,
    @Body(new ZodValidationPipe(importBoardsInputSchema))
    body: ImportBoardsInput,
  ) {
    return this.boardsService.importBoards(req.actor, body);
  }

  @Patch(":boardId")
  updateBoard(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(updateBoardInputSchema))
    body: UpdateBoardInput,
  ) {
    return this.boardsService.updateBoard(req.actor, boardId, body);
  }

  @Delete(":boardId")
  deleteBoard(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.boardsService.deleteBoard(req.actor, boardId);
  }
}
