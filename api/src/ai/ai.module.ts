import { Module } from "@nestjs/common";
import { AI_MODEL_PROVIDER } from "./ai-provider.interface";
import { AiController } from "./ai.controller";
import { AiService } from "./ai.service";
import { OpenAiModelProvider } from "./openai-ai.provider";
import { StubAiProvider } from "./stub-ai.provider";

function createAiProvider() {
  const configured = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (configured === "openai" && process.env.OPENAI_API_KEY?.trim()) {
    return new OpenAiModelProvider();
  }
  return new StubAiProvider();
}

@Module({
  controllers: [AiController],
  providers: [
    {
      provide: AI_MODEL_PROVIDER,
      useFactory: createAiProvider,
    },
    AiService,
  ],
  exports: [AiService, AI_MODEL_PROVIDER],
})
export class AiModule {}
