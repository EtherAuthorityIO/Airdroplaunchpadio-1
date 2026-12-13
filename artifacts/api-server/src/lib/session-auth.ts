import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { appSessions, appUsers, db } from "@workspace/db";

export const SESSION_COOKIE_NAME = "alp_session";
export const MIN_PASSWORD_LENGTH = 6;
export const MAX_PASSWORD_LENGTH = 128;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      appSessionUserId?: string;
      appSessionId?: string;
    }
  }
}

function scryptAsync(password: string, salt: Buffer, keylen: number, options: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function validatePassword(password: string): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password must be at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const N = 16384;
  const r = 8;
  const p = 1;
  const derived = await scryptAsync(password, salt, 64, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || !saltHex || !hashHex) {
    return false;
  }
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const derived = await scryptAsync(password, salt, expected.length, { N, r, p });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const trimmed = part.trim();
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    if (key === name) {
      try {
        return decodeURIComponent(trimmed.slice(eqIndex + 1).trim());
      } catch {
        return trimmed.slice(eqIndex + 1).trim();
      }
    }
  }
  return null;
}

export function hashSessionToken(token: string): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) {
    return createHmac("sha256", secret).update(`alp-session:${token}`).digest("hex");
  }
  return createHash("sha256").update(`alp-session:${token}`).digest("hex");
}

function isSecureCookieRequest(req: Request): boolean {
  return req.secure
    || req.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https"
    || process.env.NODE_ENV === "production";
}

export function setSessionCookie(req: Request, res: Response, rawToken: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookieRequest(req),
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureCookieRequest(req),
    path: "/",
  });
}

export async function createAppSession(
  req: Request,
  res: Response,
  userId: string,
  database: typeof db = db,
): Promise<{ sessionId: string; expiresAt: Date }> {
  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const ip = req.ip ?? "";
  const ipHash = ip ? hashSessionToken(`ip:${ip}`) : null;
  const userAgent = (req.get("user-agent") ?? "").slice(0, 256) || null;

  const [created] = await database.insert(appSessions).values({
    userId,
    tokenHash,
    expiresAt,
    lastSeenAt: now,
    ipHash,
    userAgent,
  }).returning({ id: appSessions.id });

  setSessionCookie(req, res, rawToken, expiresAt);
  req.appSessionUserId = userId;
  req.appSessionId = created?.id;
  return { sessionId: created?.id ?? "", expiresAt };
}

export async function revokeCurrentSession(
  req: Request,
  res: Response,
  database: typeof db = db,
): Promise<void> {
  const rawToken = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  if (rawToken) {
    const tokenHash = hashSessionToken(rawToken);
    await database.update(appSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(appSessions.tokenHash, tokenHash), isNull(appSessions.revokedAt)));
  }
  clearSessionCookie(req, res);
  req.appSessionUserId = undefined;
  req.appSessionId = undefined;
}

export async function revokeAllUserSessions(
  userId: string,
  database: typeof db = db,
): Promise<void> {
  await database.update(appSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(appSessions.userId, userId), isNull(appSessions.revokedAt)));
}

export function sessionAuthMiddleware(database: typeof db = db) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
      if (!rawToken) {
        next();
        return;
      }
      const tokenHash = hashSessionToken(rawToken);
      const now = new Date();
      const [session] = await database.select({
        id: appSessions.id,
        userId: appSessions.userId,
        lastSeenAt: appSessions.lastSeenAt,
        userStatus: appUsers.status,
      })
        .from(appSessions)
        .innerJoin(appUsers, eq(appUsers.clerkUserId, appSessions.userId))
        .where(and(
          eq(appSessions.tokenHash, tokenHash),
          isNull(appSessions.revokedAt),
          gt(appSessions.expiresAt, now),
        ))
        .limit(1);

      if (session && session.userStatus === "active") {
        req.appSessionUserId = session.userId;
        req.appSessionId = session.id;
        if (now.getTime() - session.lastSeenAt.getTime() > LAST_SEEN_UPDATE_INTERVAL_MS) {
          void database.update(appSessions)
            .set({ lastSeenAt: now })
            .where(eq(appSessions.id, session.id))
            .catch(() => {});
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Authentication is granted only by an active app-owned PostgreSQL session. */
export function getRequestAuth(req: Request): { userId: string | null } {
  if (req.appSessionUserId) return { userId: req.appSessionUserId };
  // Existing API tests attach a marked fake auth object; never accept it in app environments.
  if (process.env.NODE_ENV === "test") {
    const testRequest = req as Request & {
      auth?: (() => { userId?: string | null }) & { [key: symbol]: unknown };
    };
    const testAuth = testRequest.auth;
    if (testAuth?.[Symbol.for("@clerk/express.auth")]) {
      try { return { userId: testAuth().userId ?? null }; } catch { return { userId: null }; }
    }
  }
  return { userId: null };
}
