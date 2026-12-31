import { Global, Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { GoogleOAuthService } from "./google-oauth.service";
import { AccessPolicyService } from "./policies";
import { SessionAuthGuard } from "./session-auth.guard";

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    GoogleOAuthService,
    AccessPolicyService,
    SessionAuthGuard,
  ],
  exports: [
    AuthService,
    GoogleOAuthService,
    AccessPolicyService,
    SessionAuthGuard,
  ],
})
export class AuthModule {}
