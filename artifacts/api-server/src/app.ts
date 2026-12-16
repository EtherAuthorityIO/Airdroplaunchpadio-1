import express, { type Express, type Request } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import type { Logger } from "pino";
import { createRouter } from "./routes";
import { createBlogPagesRouter } from "./routes/blog";
import { logger } from "./lib/logger";
import type { RuntimeConfig } from "./lib/config";
import type { ReadinessProbe } from "./lib/readiness";
import { HttpError, errorHandler, notFound } from "./middlewares/errors";
import type { ApiDocument } from "./lib/api-documentation";
import { sessionAuthMiddleware } from "./lib/session-auth";
import { CLERK_PROXY_PATH, clerkProxyMiddleware } from "./middlewares/clerkProxyMiddleware";

/**
 * Single-origin hosting (one Node.js app behind the domain, no separate static router):
 * when FRONTEND_DIST_DIR points at the built front end, this server also serves it.
 * Unset (the default, e.g. on Replit) leaves behaviour unchanged. A relative value is
 * resolved against the directory of the running bundle.
 */
function resolveFrontendDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const configured = env.FRONTEND_DIST_DIR?.trim();
  if (!configured) return null;
  const directory = path.resolve(import.meta.dirname, configured);
  if (!existsSync(path.join(directory, "index.html"))) {
    throw new Error("FRONTEND_DIST_DIR does not contain a built front end (index.html is missing).");
  }
  return directory;
}

// Helmet's API-oriented headers must not apply to the browser application shell.
const API_ONLY_HEADERS = [
  "Content-Security-Policy",
  "Cross-Origin-Opener-Policy",
  "Cross-Origin-Resource-Policy",
  "Origin-Agent-Cluster",
];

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
  const frontendDir = resolveFrontendDir();
  if (frontendDir) {
    // Real files only; application routes fall through to the shell fallback below.
    app.use(express.static(frontendDir, {
      index: false,
      redirect: false,
      setHeaders(res, filePath) {
        const hashed = filePath.startsWith(path.join(frontendDir, "assets") + path.sep);
        res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    }));
  }
  // The Clerk proxy must run before any body parser so proxied OAuth/FAPI payloads stay untouched.
  app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());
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
  if (frontendDir) {
    const shell = path.join(frontendDir, "index.html");
    app.use((req, res, next) => {
      const navigation = (req.method === "GET" || req.method === "HEAD")
        && !req.path.startsWith("/api/") && req.path !== "/api"
        && !path.extname(req.path)
        && req.accepts("html");
      if (!navigation) { next(); return; }
      for (const header of API_ONLY_HEADERS) res.removeHeader(header);
      res.sendFile(shell);
    });
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
