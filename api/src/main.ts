import "dotenv/config";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { parseApiPort } from "./common/port.util";
import { createRateLimitMiddleware } from "./common/rate-limit.middleware";
import { createRawBodyJsonMiddleware } from "./common/raw-body.middleware";
import { corsOriginCallback } from "./realtime/cors.util";

async function bootstrap() {
  const host = process.env.API_HOST ?? "127.0.0.1";
  const port = parseApiPort(process.env.API_PORT, 4000);

  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(createRateLimitMiddleware());
  app.use(createRawBodyJsonMiddleware());

  app.enableCors({
    origin: corsOriginCallback,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
  });

  await app.listen(port, host);
  console.log(`Kanban API listening on http://${host}:${port}`);
}

void bootstrap();
