import type { Request } from "express";
import { getAuth } from "@clerk/express";
import { and, eq, isNotNull } from "drizzle-orm";
import { appUsers, db } from "@workspace/db";
import { recordCommunityActivity } from "./community-activity";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function canRecordCommunityPageVisit(req: Request): boolean {
  const ua = req.get("user-agent") ?? "";
  return req.method !== "HEAD" && Boolean(ua)
    && !/bot|crawl|spider|headless|curl|wget|lighthouse|preview|slurp/i.test(ua)
    && req.get("dnt") !== "1" && req.get("sec-gpc") !== "1";
}

export async function recordCommunityPageVisit(
  tx: Transaction, req: Request, eventType: "project_viewed" | "blog_viewed",
): Promise<void> {
  if (!canRecordCommunityPageVisit(req)) return;
  const userId = typeof (req as Request & { auth?: unknown }).auth === "function" ? getAuth(req).userId : null;
  const [profile] = userId ? await tx.select().from(appUsers).where(and(
    eq(appUsers.clerkUserId, userId), eq(appUsers.status, "active"), isNotNull(appUsers.emailVerifiedAt),
  )).limit(1) : [];
  await recordCommunityActivity(tx, {
    eventType,
    actorUserId: profile?.clerkUserId ?? null,
    // Do not infer a visitor's country from examples or untrusted geo headers.
    countryName: profile?.countryName ?? null,
    countryCode: profile?.countryCode ?? null,
  });
}
