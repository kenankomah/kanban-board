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
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  askBoardInputSchema,
  createDocumentInputSchema,
  searchKnowledgeInputSchema,
  updateDocumentInputSchema,
  type AskBoardInput,
  type CreateDocumentInput,
  type SearchKnowledgeInput,
  type UpdateDocumentInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { KnowledgeService } from "./knowledge.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class KnowledgeController {
  constructor(private readonly knowledgeService: KnowledgeService) {}

  @Get("boards/:boardId/documents")
  listBoardDocuments(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.knowledgeService.listBoardDocuments(req.actor, boardId);
  }

  @Post("boards/:boardId/documents")
  createBoardDocument(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(createDocumentInputSchema))
    body: CreateDocumentInput,
  ) {
    return this.knowledgeService.createBoardDocument(req.actor, boardId, body);
  }

  @Patch("documents/:documentId")
  updateDocument(
    @Req() req: AuthenticatedRequest,
    @Param("documentId") documentId: string,
    @Body(new ZodValidationPipe(updateDocumentInputSchema))
    body: UpdateDocumentInput,
  ) {
    return this.knowledgeService.updateDocument(req.actor, documentId, body);
  }

  @Delete("documents/:documentId")
  deleteDocument(
    @Req() req: AuthenticatedRequest,
    @Param("documentId") documentId: string,
  ) {
    return this.knowledgeService.deleteDocument(req.actor, documentId);
  }

  @Post("boards/:boardId/knowledge/search")
  @HttpCode(HttpStatus.OK)
  searchKnowledge(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(searchKnowledgeInputSchema))
    body: SearchKnowledgeInput,
  ) {
    return this.knowledgeService.searchKnowledge(req.actor, boardId, body);
  }

  @Post("boards/:boardId/ask")
  @HttpCode(HttpStatus.OK)
  askBoard(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(askBoardInputSchema))
    body: AskBoardInput,
  ) {
    return this.knowledgeService.askBoard(req.actor, boardId, body);
  }
}
