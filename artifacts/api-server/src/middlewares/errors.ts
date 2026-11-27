import type { ErrorRequestHandler, RequestHandler } from "express";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "Resource not found.", requestId: String(req.id) },
  });
};

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) { next(error); return; }
  const parserError = error as { type?: string };
  const status = error instanceof HttpError ? error.status
    : parserError?.type === "entity.too.large" ? 413
      : parserError?.type === "entity.parse.failed" ? 400 : 500;
  const code = error instanceof HttpError ? error.code
    : status === 413 ? "PAYLOAD_TOO_LARGE" : status === 400 ? "INVALID_JSON" : "INTERNAL_ERROR";
  const message = error instanceof HttpError ? error.message
    : status === 413 ? "Request body exceeds the size limit."
      : status === 400 ? "Request body must be valid JSON." : "The request could not be completed.";
  req.log[status >= 500 ? "error" : "warn"]({ code, status }, "Request rejected");
  res.status(status).json({ error: { code, message, requestId: String(req.id) } });
};
