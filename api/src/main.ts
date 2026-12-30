import "dotenv/config";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { json } from "express";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(json({ limit: "12mb" }));

  const origins = (
    process.env.CORS_ORIGIN ??
    "http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:3187"
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowLocalhostPorts = process.env.NODE_ENV !== "production";
  const localhostOriginPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (
        !origin ||
        origins.includes(origin) ||
        (allowLocalhostPorts && localhostOriginPattern.test(origin))
      ) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  });

  const host = process.env.API_HOST ?? "127.0.0.1";
  const port = Number(process.env.API_PORT ?? 4000);
  await app.listen(port, host);
  console.log(`Kanban API listening on http://${host}:${port}`);
}

void bootstrap();
