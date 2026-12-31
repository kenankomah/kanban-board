import { json, type Request } from "express";

export interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

export function createRawBodyJsonMiddleware(limit = "12mb") {
  return json({
    limit,
    verify: (req, _res, buf) => {
      (req as RawBodyRequest).rawBody = Buffer.from(buf);
    },
  });
}
