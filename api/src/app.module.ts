import { Module } from "@nestjs/common";
import { ActivityModule } from "./activity/activity.module";
import { AiModule } from "./ai/ai.module";
import { AuthModule } from "./auth/auth.module";
import { BoardsModule } from "./boards/boards.module";
import { DemoModule } from "./demo/demo.module";
import { GitHubModule } from "./github/github.module";
import { HealthController } from "./health/health.controller";
import { KnowledgeModule } from "./knowledge/knowledge.module";
import { PlannerModule } from "./planner/planner.module";
import { PrismaModule } from "./prisma/prisma.module";
import { RealtimeModule } from "./realtime/realtime.module";
import { TasksModule } from "./tasks/tasks.module";
import { WorkspacesModule } from "./workspaces/workspaces.module";

@Module({
  imports: [
    PrismaModule,
    ActivityModule,
    AuthModule,
    RealtimeModule,
    WorkspacesModule,
    BoardsModule,
    TasksModule,
    AiModule,
    KnowledgeModule,
    PlannerModule,
    GitHubModule,
    DemoModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
