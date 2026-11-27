import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import {
  GetAccountProfileResponse,
  UpdateEmailPreferencesResponse,
  UpdateEmailPreferencesBody,
} from "@workspace/api-zod";
import { appUsers, db } from "@workspace/db";
import { requireAccount } from "../lib/authz";
import { HttpError } from "../middlewares/errors";

const router: IRouter = Router();

router.get("/account/profile", async (req, res): Promise<void> => {
  const user = await requireAccount(req);
  if (!user.email || !user.emailVerifiedAt) {
    throw new HttpError(409, "VERIFIED_EMAIL_REQUIRED", "A verified email address is required.");
  }
  res.json(GetAccountProfileResponse.parse({
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt.toISOString(),
    marketingSubscribed: user.marketingSubscribed,
    registeredAt: user.createdAt.toISOString(),
  }));
});

router.patch("/account/profile", async (req, res): Promise<void> => {
  const user = await requireAccount(req);
  const parsed = UpdateEmailPreferencesBody.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, "INVALID_EMAIL_PREFERENCES", "Choose a valid email preference.");
  }
  const updatedAt = new Date();
  const [updated] = await db.update(appUsers).set({
    marketingSubscribed: parsed.data.marketingSubscribed,
    marketingSubscribedAt: parsed.data.marketingSubscribed ? updatedAt : null,
    updatedAt,
  }).where(eq(appUsers.clerkUserId, user.clerkUserId)).returning();
  if (!updated) throw new HttpError(500, "PREFERENCES_UNAVAILABLE", "Your email preference could not be saved.");
  res.json(UpdateEmailPreferencesResponse.parse({
    marketingSubscribed: updated.marketingSubscribed,
    updatedAt: updated.updatedAt.toISOString(),
  }));
});

export default router;
