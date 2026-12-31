import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PlannerService } from "./planner.service";

@Injectable()
export class SummarySchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SummarySchedulerService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly planner: PlannerService) {}

  onModuleInit() {
    if (process.env.SUMMARY_SCHEDULER_ENABLED !== "true") {
      return;
    }
    const intervalMs = Math.max(
      60_000,
      Number(process.env.SUMMARY_SCHEDULER_INTERVAL_MS) || 15 * 60 * 1000,
    );
    this.logger.log(
      `Opt-in summary scheduler enabled (polling every ${Math.round(intervalMs / 1000)}s).`,
    );
    this.timer = setInterval(() => {
      void this.runTick();
    }, intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runTick(now = new Date()) {
    if (this.running) return { generatedCount: 0, generatedIds: [] as string[] };
    this.running = true;
    try {
      return await this.planner.runDueSchedules(now);
    } catch (err) {
      this.logger.error(
        `Scheduled summary tick failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { generatedCount: 0, generatedIds: [] as string[] };
    } finally {
      this.running = false;
    }
  }
}
