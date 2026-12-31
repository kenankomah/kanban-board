import { Module } from "@nestjs/common";
import { DiffQueueService } from "./diff-queue.service";
import { GitHubWebhookController } from "./github-webhook.controller";
import { GitHubController } from "./github.controller";
import { GitHubService } from "./github.service";

@Module({
  controllers: [GitHubController, GitHubWebhookController],
  providers: [DiffQueueService, GitHubService],
  exports: [GitHubService, DiffQueueService],
})
export class GitHubModule {}
