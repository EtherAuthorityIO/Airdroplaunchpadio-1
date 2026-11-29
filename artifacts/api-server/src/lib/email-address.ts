import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

export function normalizeEmailAddress(value: string): string {
  const email = value.trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1 || email.indexOf("@") !== at) {
    throw new Error("A valid email address is required.");
  }

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const canonicalLocal = local.split("+", 1)[0].replaceAll(".", "");
    if (!canonicalLocal) throw new Error("A valid email address is required.");
    return `${canonicalLocal}@gmail.com`;
  }
  return email;
}

export function hashEmailOtp(secret: string, normalizedEmail: string, code: string): string {
  return createHmac("sha256", secret).update(`signup-email-verification:${normalizedEmail}:${code}`).digest("hex");
}

export function hashRateLimitKey(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function generateEmailOtp(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

export function safeEqualHex(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}
