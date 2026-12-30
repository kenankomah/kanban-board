import {
  BadRequestException,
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
  addTaskCommentInputSchema,
  claimTaskInputSchema,
  createTaskInputSchema,
  moveTaskInputSchema,
  submitForReviewInputSchema,
  toggleSubtaskInputSchema,
  updateTaskInputSchema,
  type AddTaskCommentInput,
  type ClaimTaskInput,
  type CreateTaskInput,
  type MoveTaskInput,
  type SubmitForReviewInput,
  type ToggleSubtaskInput,
  type UpdateTaskInput,
} from "../../../shared/contracts";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "../auth/session-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { TasksService } from "./tasks.service";

@Controller()
@UseGuards(SessionAuthGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get("boards/:boardId/next-task")
  getNextTask(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
  ) {
    return this.tasksService.getNextTask(req.actor, boardId);
  }

  @Get("tasks/:taskId")
  getTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
  ) {
    return this.tasksService.getTask(req.actor, taskId);
  }

  @Get("tasks/:taskId/dependencies")
  getTaskDependencies(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
  ) {
    return this.tasksService.getTaskDependencies(req.actor, taskId);
  }

  @Post("tasks/:taskId/claim")
  @HttpCode(HttpStatus.OK)
  claimTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(claimTaskInputSchema))
    body: ClaimTaskInput,
  ) {
    return this.tasksService.claimTask(req.actor, taskId, body);
  }

  @Get("tasks/:taskId/comments")
  listComments(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
  ) {
    return this.tasksService.listComments(req.actor, taskId);
  }

  @Post("tasks/:taskId/comments")
  addComment(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(addTaskCommentInputSchema))
    body: AddTaskCommentInput,
  ) {
    return this.tasksService.addComment(req.actor, taskId, body);
  }

  @Post("tasks/:taskId/submit-for-review")
  @HttpCode(HttpStatus.OK)
  submitForReview(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(submitForReviewInputSchema))
    body: SubmitForReviewInput,
  ) {
    return this.tasksService.submitForReview(req.actor, taskId, body);
  }

  @Post("boards/:boardId/tasks")
  createTask(
    @Req() req: AuthenticatedRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(createTaskInputSchema))
    body: CreateTaskInput,
  ) {
    return this.tasksService.createTask(req.actor, boardId, body);
  }

  @Patch("tasks/:taskId")
  updateTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(updateTaskInputSchema))
    body: UpdateTaskInput,
  ) {
    return this.tasksService.updateTask(req.actor, taskId, body);
  }

  @Post("tasks/:taskId/move")
  @HttpCode(HttpStatus.OK)
  moveTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(moveTaskInputSchema))
    body: MoveTaskInput,
  ) {
    return this.tasksService.moveTask(req.actor, taskId, body);
  }

  @Patch("tasks/:taskId/subtasks/:subtaskId")
  toggleSubtask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Param("subtaskId") subtaskId: string,
    @Body(new ZodValidationPipe(toggleSubtaskInputSchema))
    body: ToggleSubtaskInput,
  ) {
    return this.tasksService.toggleSubtask(
      req.actor,
      taskId,
      subtaskId,
      body,
    );
  }

  @Delete("tasks/:taskId")
  deleteTask(
    @Req() req: AuthenticatedRequest,
    @Param("taskId") taskId: string,
    @Query("expectedBoardRevision") expectedRevisionRaw?: string,
  ) {
    let expectedBoardRevision: number | undefined;
    if (expectedRevisionRaw !== undefined) {
      const parsed = Number(expectedRevisionRaw);
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new BadRequestException(
          "expectedBoardRevision must be a positive integer.",
        );
      }
      expectedBoardRevision = parsed;
    }
    return this.tasksService.deleteTask(
      req.actor,
      taskId,
      expectedBoardRevision,
    );
  }
}
