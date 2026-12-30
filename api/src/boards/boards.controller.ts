import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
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
  LocalDemoGuard,
  type DemoWorkspaceRequest,
} from "../common/local-demo.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { BoardsService } from "./boards.service";

@Controller("boards")
@UseGuards(LocalDemoGuard)
export class BoardsController {
  constructor(private readonly boardsService: BoardsService) {}

  @Get()
  listBoards(@Req() req: DemoWorkspaceRequest) {
    return this.boardsService.listBoards(req.workspace);
  }

  @Get(":boardId")
  getBoard(
    @Req() req: DemoWorkspaceRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.boardsService.getBoard(req.workspace.id, boardId);
  }

  @Post()
  createBoard(
    @Req() req: DemoWorkspaceRequest,
    @Body(new ZodValidationPipe(createBoardInputSchema))
    body: CreateBoardInput,
  ) {
    return this.boardsService.createBoard(req.workspace.id, body);
  }

  @Post("import")
  importBoards(
    @Req() req: DemoWorkspaceRequest,
    @Body(new ZodValidationPipe(importBoardsInputSchema))
    body: ImportBoardsInput,
  ) {
    return this.boardsService.importBoards(req.workspace.id, body);
  }

  @Patch(":boardId")
  updateBoard(
    @Req() req: DemoWorkspaceRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(updateBoardInputSchema))
    body: UpdateBoardInput,
  ) {
    return this.boardsService.updateBoard(req.workspace.id, boardId, body);
  }

  @Delete(":boardId")
  deleteBoard(
    @Req() req: DemoWorkspaceRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.boardsService.deleteBoard(req.workspace.id, boardId);
  }
}
