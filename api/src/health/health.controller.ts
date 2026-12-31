import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";

const STARTED_AT = Date.now();

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: "ok",
        database: "connected",
        uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000),
        version: process.env.npm_package_version ?? "0.1.0",
        aiProvider: process.env.AI_PROVIDER ?? "stub",
        demoResetEnabled: process.env.LOCAL_DEMO_ENABLED !== "false",
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: "error",
        database: "disconnected",
        timestamp: new Date().toISOString(),
      });
    }
  }
}
