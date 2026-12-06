import { createHmac } from "node:crypto";
import type { Request } from "express";
import { hashRateLimitKey, safeEqualHex } from "./email-address";
import { HttpError } from "../middlewares/errors";

export type NewsletterTokenPurpose = "confirmation" | "unsubscribe";

export function newsletterSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(503, "NEWSLETTER_SECURITY_UNAVAILABLE", "Newsletter verification is not configured.");
  }
  return secret;
}

export function newsletterEmailHash(secret: string, canonicalEmail: string): string {
  return hashRateLimitKey(secret, `newsletter-email:${canonicalEmail}`);
}

export function newsletterCapability(
  secret: string,
  purpose: NewsletterTokenPurpose,
  subject: string,
  version?: number,
): string {
  return createHmac("sha256", secret)
    .update(`airdrop-launchpad:newsletter:${purpose}:${subject}:${version ?? "stable"}`)
    .digest("hex");
}

export function verifyNewsletterCapability(
  secret: string,
  purpose: NewsletterTokenPurpose,
  subject: string,
  token: string,
  version?: number,
): boolean {
  return safeEqualHex(newsletterCapability(secret, purpose, subject, version), token);
}

function validOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.origin !== value || url.username || url.password) return null;
    if (process.env.APP_ENV !== "development" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function trustedEmailOrigin(req: Request): string {
  const allowlist = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
  const configuredSite = process.env.PUBLIC_SITE_URL?.trim();
  if (configuredSite) {
    const origin = validOrigin(configuredSite);
    if (!origin || (allowlist.length > 0 && !allowlist.includes(origin))) {
      throw new HttpError(503, "NEWSLETTER_ORIGIN_UNAVAILABLE", "Newsletter links are not configured for a trusted website address.");
    }
    return origin;
  }

  const requestOrigin = req.get("origin");
  if (requestOrigin && allowlist.includes(requestOrigin)) return requestOrigin;

  if (process.env.APP_ENV === "development") {
    const host = req.get("x-forwarded-host")?.split(",")[0]?.trim() || req.get("host");
    if (host && /^[a-zA-Z0-9.:[\]-]+$/.test(host)) {
      const origin = validOrigin(`${req.protocol}://${host}`);
      if (origin) return origin;
    }
  }

  if (allowlist.length === 1) {
    const origin = validOrigin(allowlist[0]!);
    if (origin) return origin;
  }
  throw new HttpError(503, "NEWSLETTER_ORIGIN_UNAVAILABLE", "Newsletter links are not configured for a trusted website address.");
}

export function newsletterConfirmationUrl(origin: string, subscriberId: string, version: number, token: string): string {
  const query = new URLSearchParams({
    subscriberId,
    version: String(version),
    token,
  });
  return `${origin}/api/newsletter/confirm?${query.toString()}`;
}

export function newsletterUnsubscribeUrl(
  origin: string,
  subjectType: "subscriber" | "account",
  subjectId: string,
  token: string,
): string {
  const query = new URLSearchParams({ subjectType, subjectId, token });
  return `${origin}/api/newsletter/unsubscribe?${query.toString()}`;
}
