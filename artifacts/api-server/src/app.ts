import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { createRouter } from "./routes";
import { logger } from "./lib/logger";
import type { RuntimeConfig } from "./lib/config";
import type { ReadinessProbe } from "./lib/readiness";
import { HttpError, errorHandler, notFound } from "./middlewares/errors";
import type { ApiDocument } from "./lib/api-documentation";

export function createApp(options: {
  config: RuntimeConfig;
  probe: ReadinessProbe;
  openApiDocument: ApiDocument;
  requestLogger?: Logger;
}): Express {
  const app: Express = express();
  app.disable("x-powered-by");
  app.set("query parser", "simple");

  app.use(
  pinoHttp({
    logger: options.requestLogger ?? logger,
    genReqId: () => randomUUID(),
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
  app.use((_req, res, next) => {
    res.setHeader("X-Request-Id", String(_req.id));
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || options.config.allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new HttpError(403, "ORIGIN_FORBIDDEN", "This request origin is not allowed."));
      }
    },
    methods: ["GET", "HEAD", "OPTIONS"],
    credentials: false,
  }));
  app.use(express.json({ limit: "32kb", strict: true }));
  app.use(express.urlencoded({ extended: false, limit: "32kb" }));

  app.use("/api", createRouter(options.probe, options.openApiDocument));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
