import { json, type NextFunction, type Request, type Response } from "express";

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export interface PayloadLimitOptions {
  defaultLimit?: string;
  importLimit?: string;
  webhookLimit?: string;
  documentLimit?: string;
}

function createParser(limit: string) {
  return json({
    limit,
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = Buffer.from(buf);
    },
  });
}

/**
 * Route-aware JSON parser that captures exact raw request bytes (`req.rawBody`)
 * for GitHub HMAC verification while enforcing tight payload caps per route class.
 */
export function createRawBodyJsonMiddleware(
  optionsOrLimit: string | PayloadLimitOptions = {},
) {
  const options: PayloadLimitOptions =
    typeof optionsOrLimit === "string"
      ? { defaultLimit: optionsOrLimit }
      : optionsOrLimit;

  const defaultParser = createParser(
    options.defaultLimit ?? process.env.API_MAX_JSON_BODY ?? "1mb",
  );
  const importParser = createParser(options.importLimit ?? "10mb");
  const webhookParser = createParser(options.webhookLimit ?? "2mb");
  const documentParser = createParser(options.documentLimit ?? "2mb");

  return (req: Request, res: Response, next: NextFunction) => {
    const parser = req.path.startsWith("/boards/import")
      ? importParser
      : req.path.startsWith("/webhooks/github")
        ? webhookParser
        : req.path.includes("/documents") || req.path.startsWith("/ai/brief/")
          ? documentParser
          : defaultParser;

    parser(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      const errObj = err as { status?: number; type?: string; message?: string };
      if (errObj.status === 413 || errObj.type === "entity.too.large") {
        res.status(413).json({
          statusCode: 413,
          error: "Payload Too Large",
          message:
            "Request body exceeds the maximum allowed payload size for this endpoint.",
        });
        return;
      }
      if (errObj.status === 400 || errObj.type === "entity.parse.failed") {
        res.status(400).json({
          statusCode: 400,
          error: "Bad Request",
          message: "Malformed JSON request body.",
        });
        return;
      }
      next(err);
    });
  };
}
