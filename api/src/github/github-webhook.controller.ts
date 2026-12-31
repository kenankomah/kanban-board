import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from "@nestjs/common";
import type { RawBodyRequest } from "../common/raw-body.middleware";
import { GitHubService } from "./github.service";

/**
 * Unauthenticated GitHub App webhook receiver authenticated strictly by
 * raw-body HMAC-SHA256 (`X-Hub-Signature-256`) and repo-to-board mapping.
 */
@Controller("webhooks/github")
export class GitHubWebhookController {
  constructor(private readonly github: GitHubService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  receiveWebhook(
    @Req() req: RawBodyRequest,
    @Headers("x-github-delivery") deliveryId: string | undefined,
    @Headers("x-github-event") eventName: string | undefined,
    @Headers("x-hub-signature-256") signature256: string | undefined,
    @Body() payload: Record<string, unknown>,
  ) {
    return this.github.handleWebhook({
      deliveryId,
      eventName,
      signature256,
      rawBody: req.rawBody,
      payload:
        typeof payload === "object" && payload !== null ? payload : {},
    });
  }
}
