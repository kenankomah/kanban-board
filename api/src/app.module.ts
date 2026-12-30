import { Module } from "@nestjs/common";
import { BoardsModule } from "./boards/boards.module";
import { HealthController } from "./health/health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { TasksModule } from "./tasks/tasks.module";

@Module({
  imports: [PrismaModule, BoardsModule, TasksModule],
  controllers: [HealthController],
})
export class AppModule {}
