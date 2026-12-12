import { eq } from "drizzle-orm";
import type { Request } from "express";
import { appUsers, db, type AppUser } from "@workspace/db";
import { HttpError } from "../middlewares/errors";
import { getRequestAuth } from "./session-auth";

export async function requireAccount(req: Request, database: typeof db = db): Promise<AppUser> {
  const { userId } = getRequestAuth(req);
  if (!userId) {
    throw new HttpError(401, "AUTHENTICATION_REQUIRED", "Sign in to continue.");
  }
  const [user] = await database.select().from(appUsers)
    .where(eq(appUsers.clerkUserId, userId))
    .limit(1);
  if (!user || user.status !== "active") {
    throw new HttpError(403, "ACCOUNT_UNAVAILABLE", "This account cannot access the requested feature.");
  }
  return user;
}

export async function requireAdmin(req: Request, database: typeof db = db): Promise<AppUser> {
  const user = await requireAccount(req, database);
  if (user.role !== "admin" && user.role !== "super_admin") {
    throw new HttpError(403, "ADMIN_ACCESS_REQUIRED", "This account cannot access the Admin Panel.");
  }
  return user;
}

export async function requireSuperAdmin(req: Request, database: typeof db = db): Promise<AppUser> {
  const user = await requireAccount(req, database);
  if (user.role !== "super_admin") {
    throw new HttpError(403, "SUPER_ADMIN_ACCESS_REQUIRED", "Super Admin access is required to change administrator roles.");
  }
  return user;
}
