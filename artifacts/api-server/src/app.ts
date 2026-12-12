import express, { type Express, type Request } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { createRouter } from "./routes";
import { createBlogPagesRouter } from "./routes/blog";
import { logger } from "./lib/logger";
import type { RuntimeConfig } from "./lib/config";
import type { ReadinessProbe } from "./lib/readiness";
import { HttpError, errorHandler, notFound } from "./middlewares/errors";
import type { ApiDocument } from "./lib/api-documentation";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import { sessionAuthMiddleware } from "./lib/session-auth";

function isSameHostOrigin(req: Request, origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== origin) return false;
    const hosts = [
      req.get("host"),
      req.get("x-forwarded-host")?.split(",")[0]?.trim(),
    ].filter((host): host is string => Boolean(host));
    return hosts.some((host) => parsed.host.toLowerCase() === host.toLowerCase());
  } catch {
    return false;
  }
}

export function createApp(options: {
  config: RuntimeConfig;
  probe: ReadinessProbe;
  openApiDocument: ApiDocument;
  requestLogger?: Logger;
}): Express {
  const app: Express = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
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
  app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
  app.use(
    clerkMiddleware((req) => ({
      publishableKey: publishableKeyFromHost(
        getClerkProxyHost(req) ?? "",
        process.env.CLERK_PUBLISHABLE_KEY,
      ),
    })),
  );
  app.use(sessionAuthMiddleware());
  app.use((_req, res, next) => {
    res.setHeader("X-Request-Id", String(_req.id));
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(helmet());
  app.use(cors((req, callback) => {
    const origin = req.get("origin");
    const sameHostDevelopmentOrigin = options.config.environment === "development"
      && origin !== undefined
      && isSameHostOrigin(req, origin);
    if (!origin || options.config.allowedOrigins.includes(origin) || sameHostDevelopmentOrigin) {
      callback(null, {
        origin: origin ?? false,
        methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        credentials: true,
      });
      return;
    }
    callback(new HttpError(403, "ORIGIN_FORBIDDEN", "This request origin is not allowed."));
  }));
  app.use("/api/admin/blog", express.json({ limit: "1mb", strict: true }));
  app.use(express.json({ limit: "32kb", strict: true }));
  app.use(express.urlencoded({ extended: false, limit: "32kb" }));

  app.use(createBlogPagesRouter());
  app.use("/api", createRouter(options.probe, options.openApiDocument));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
