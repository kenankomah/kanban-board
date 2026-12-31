import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  loginInputSchema,
  registerInputSchema,
  type AuthProvidersResponse,
  type LoginInput,
  type RegisterInput,
} from "../../../shared/contracts";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { AuthService } from "./auth.service";
import { GoogleOAuthService } from "./google-oauth.service";
import {
  SessionAuthGuard,
  type AuthenticatedRequest,
} from "./session-auth.guard";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly googleOAuth: GoogleOAuthService,
  ) {}

  @Get("providers")
  providers(): AuthProvidersResponse {
    return {
      google: {
        enabled: this.googleOAuth.isConfigured(),
        startPath: "/auth/google/start",
      },
    };
  }

  @Get("google/start")
  googleStart(
    @Req() req: Request,
    @Res() res: Response,
    @Query("mode") mode?: string,
    @Query("workspaceName") workspaceName?: string,
    @Query("redirectTo") redirectTo?: string,
  ) {
    const authorizationUrl = this.googleOAuth.createAuthorizationRedirect({
      req,
      res,
      mode,
      workspaceName,
      redirectTo,
    });
    res.redirect(HttpStatus.FOUND, authorizationUrl);
  }

  @Get("google/callback")
  async googleCallback(
    @Req() req: Request,
    @Res() res: Response,
    @Query("code") code?: string,
    @Query("state") state?: string,
    @Query("error") oauthError?: string,
  ) {
    const stateCheck = this.googleOAuth.readAndValidateCallbackState(
      req,
      res,
      state,
    );
    if (!stateCheck.ok) {
      res.redirect(HttpStatus.FOUND, stateCheck.errorRedirectUrl);
      return;
    }

    const { statePayload } = stateCheck;

    if (oauthError) {
      const message =
        oauthError === "access_denied"
          ? "Google sign-in was cancelled."
          : "Google sign-in could not be completed. Please try again.";
      res.redirect(
        HttpStatus.FOUND,
        this.googleOAuth.buildErrorRedirectUrl(
          statePayload.redirectTo,
          message,
          statePayload.mode,
        ),
      );
      return;
    }

    if (!code?.trim()) {
      res.redirect(
        HttpStatus.FOUND,
        this.googleOAuth.buildErrorRedirectUrl(
          statePayload.redirectTo,
          "Google sign-in did not return an authorization code.",
          statePayload.mode,
        ),
      );
      return;
    }

    try {
      const profile = await this.googleOAuth.exchangeCodeForProfile({
        code: code.trim(),
        codeVerifier: statePayload.codeVerifier,
        redirectUri: statePayload.callbackUrl,
        expectedNonce: statePayload.nonce,
      });

      await this.authService.authenticateWithGoogle(
        profile,
        { workspaceName: statePayload.workspaceName },
        res,
      );

      res.redirect(HttpStatus.FOUND, statePayload.redirectTo);
    } catch (error) {
      const message =
        error instanceof HttpException
          ? error.message
          : "Google authentication failed. Please try again.";
      res.redirect(
        HttpStatus.FOUND,
        this.googleOAuth.buildErrorRedirectUrl(
          statePayload.redirectTo,
          message,
          statePayload.mode,
        ),
      );
    }
  }

  @Post("register")
  register(
    @Body(new ZodValidationPipe(registerInputSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.register(body, res);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(loginInputSchema)) body: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.login(body, res);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.logout(req.sessionId, res);
  }

  @Get("me")
  @UseGuards(SessionAuthGuard)
  me(@Req() req: AuthenticatedRequest) {
    return this.authService.me({
      id: req.actor.id,
      email: req.actor.email,
      name: req.actor.name,
    });
  }
}
