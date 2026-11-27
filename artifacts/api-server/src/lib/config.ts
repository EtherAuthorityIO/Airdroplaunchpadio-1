export type AppEnvironment = "development" | "staging" | "production";

export interface RuntimeConfig {
  environment: AppEnvironment;
  port: number;
  allowedOrigins: string[];
  shutdownTimeoutMs: number;
}

export function readConfig(env: NodeJS.ProcessEnv): RuntimeConfig {
  const environment = env.APP_ENV;
  if (!["development", "staging", "production"].includes(environment ?? "")) {
    throw new Error("APP_ENV must explicitly identify development, staging or production.");
  }
  if (env.NODE_ENV === "production" && environment === "development") {
    throw new Error("Production builds cannot run with development configuration.");
  }
  if (environment !== "development" && env.NODE_ENV !== "production") {
    throw new Error("Staging and production require NODE_ENV=production.");
  }
  const port = Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required.");
  }
  try {
    const connection = new URL(env.DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(connection.protocol)) throw new Error();
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "").split(",").filter(Boolean);
  for (const origin of allowedOrigins) {
    try {
      const url = new URL(origin);
      if (!["http:", "https:"].includes(url.protocol) || url.origin !== origin) throw new Error();
      if (environment !== "development" && url.protocol !== "https:") throw new Error();
    } catch {
      throw new Error("ALLOWED_ORIGINS must contain exact HTTP(S) origins; HTTPS is required outside development.");
    }
  }
  return {
    environment: environment as AppEnvironment,
    port,
    allowedOrigins,
    shutdownTimeoutMs: 10_000,
  };
}
