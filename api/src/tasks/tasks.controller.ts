import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
  createTaskInputSchema,
  moveTaskInputSchema,
  toggleSubtaskInputSchema,
  updateTaskInputSchema,
  type CreateTaskInput,
  type MoveTaskInput,
  type ToggleSubtaskInput,
  type UpdateTaskInput,
} from "../../../shared/contracts";
import {
  LocalDemoGuard,
  type DemoWorkspaceRequest,
} from "../common/local-demo.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { TasksService } from "./tasks.service";

@Controller()
@UseGuards(LocalDemoGuard)
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post("boards/:boardId/tasks")
  createTask(
    @Req() req: DemoWorkspaceRequest,
    @Param("boardId") boardId: string,
    @Body(new ZodValidationPipe(createTaskInputSchema))
    body: CreateTaskInput,
  ) {
    return this.tasksService.createTask(req.workspace.id, boardId, body);
  }

  @Patch("tasks/:taskId")
  updateTask(
    @Req() req: DemoWorkspaceRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(updateTaskInputSchema))
    body: UpdateTaskInput,
  ) {
    return this.tasksService.updateTask(req.workspace.id, taskId, body);
  }

  @Post("tasks/:taskId/move")
  @HttpCode(HttpStatus.OK)
  moveTask(
    @Req() req: DemoWorkspaceRequest,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(moveTaskInputSchema))
    body: MoveTaskInput,
  ) {
    return this.tasksService.moveTask(req.workspace.id, taskId, body);
  }

  @Patch("tasks/:taskId/subtasks/:subtaskId")
  toggleSubtask(
    @Req() req: DemoWorkspaceRequest,
    @Param("taskId") taskId: string,
    @Param("subtaskId") subtaskId: string,
    @Body(new ZodValidationPipe(toggleSubtaskInputSchema))
    body: ToggleSubtaskInput,
  ) {
    return this.tasksService.toggleSubtask(
      req.workspace.id,
      taskId,
      subtaskId,
      body,
    );
  }

  @Delete("tasks/:taskId")
  deleteTask(
    @Req() req: DemoWorkspaceRequest,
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
      req.workspace.id,
      taskId,
      expectedBoardRevision,
    );
  }
}
