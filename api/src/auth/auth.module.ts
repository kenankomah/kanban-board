import { Global, Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { AccessPolicyService } from "./policies";
import { SessionAuthGuard } from "./session-auth.guard";

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, AccessPolicyService, SessionAuthGuard],
  exports: [AuthService, AccessPolicyService, SessionAuthGuard],
})
export class AuthModule {}
