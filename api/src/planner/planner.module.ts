import { Module } from "@nestjs/common";
import { PlannerController } from "./planner.controller";
import { PlannerService } from "./planner.service";
import { SummarySchedulerService } from "./summary-scheduler.service";

@Module({
  controllers: [PlannerController],
  providers: [PlannerService, SummarySchedulerService],
  exports: [PlannerService, SummarySchedulerService],
})
export class PlannerModule {}
