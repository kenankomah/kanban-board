import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { AuthModule } from "../auth/auth.module";
import {
  EMBEDDING_PROVIDER,
  LocalSemanticEmbeddingProvider,
  OpenAiEmbeddingProvider,
} from "./embedding-provider";
import { KnowledgeController } from "./knowledge.controller";
import { KnowledgeService } from "./knowledge.service";

@Module({
  imports: [AuthModule, AiModule],
  controllers: [KnowledgeController],
  providers: [
    LocalSemanticEmbeddingProvider,
    OpenAiEmbeddingProvider,
    {
      provide: EMBEDDING_PROVIDER,
      useFactory: (
        local: LocalSemanticEmbeddingProvider,
        openai: OpenAiEmbeddingProvider,
      ) => {
        const configured = (
          process.env.EMBEDDING_PROVIDER ?? "local"
        ).toLowerCase();
        if (configured === "openai" && process.env.OPENAI_API_KEY?.trim()) {
          return openai;
        }
        return local;
      },
      inject: [LocalSemanticEmbeddingProvider, OpenAiEmbeddingProvider],
    },
    KnowledgeService,
  ],
  exports: [KnowledgeService, EMBEDDING_PROVIDER],
})
export class KnowledgeModule {}
