import { createCipheriv, createDecipheriv, createHash, createHmac, ECDH, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpError } from "../middlewares/errors";

function rootKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, "PUSH_ENCRYPTION_UNAVAILABLE", "Browser push requires the server's securely configured SESSION_SECRET of at least 32 characters.");
  return createHash("sha256").update(`airdrop-browser-push-v1:${secret}`).digest();
}
export function sealPushSecret(value: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", rootKey(), iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}
export function openPushSecret(value: string) {
  try {
    const [version, iv, tag, body] = value.split(".");
    if (version !== "v1" || !iv || !tag || !body) throw new Error("Invalid cipher");
    const cipher = createDecipheriv("aes-256-gcm", rootKey(), Buffer.from(iv, "base64url"));
    cipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([cipher.update(Buffer.from(body, "base64url")), cipher.final()]).toString("utf8");
  } catch { throw new HttpError(503, "PUSH_KEY_UNAVAILABLE", "The stored push credentials cannot be decrypted. Restore the original server signing secret; existing credentials must not be silently replaced."); }
}
export const pushHash = (value: string) => createHash("sha256").update(value).digest("hex");
export const newPushCapability = () => randomBytes(32).toString("base64url");
export function equalPushProof(left: string, right: string) {
  const a = Buffer.from(left), b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function pushReceiptToken(deliveryId: string) {
  return createHmac("sha256", rootKey()).update(`receipt:${deliveryId}`).digest("base64url");
}
export function validatePushDestination(value: string | null): string | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  if (/[\u0000-\u0020\\]/.test(trimmed)) throw new HttpError(400, "INVALID_PUSH_DESTINATION", "Use a valid HTTPS destination or a relative website path without spaces.");
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* readable validation below */ }
  throw new HttpError(400, "INVALID_PUSH_DESTINATION", "The destination must be an HTTPS URL or a relative website path. Script and data URLs are not allowed.");
}
export function validatePushSubject(value: string) {
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(value)) return value;
  try { const u = new URL(value); if (u.protocol === "https:" && !u.username && !u.password) return u.href; } catch { /* validation */ }
  throw new HttpError(400, "INVALID_PUSH_CONTACT", "Enter a valid mailto: contact address or HTTPS contact page for VAPID.");
}
export type StoredPushSubscription = { endpoint: string; keys: { auth: string; p256dh: string }; expirationTime?: number | null };
export function validatePushSubscription(value: StoredPushSubscription) {
  let endpoint: URL;
  try { endpoint = new URL(value.endpoint); } catch { throw new HttpError(400, "INVALID_PUSH_ENDPOINT", "The browser returned an invalid push endpoint."); }
  const host = endpoint.hostname.toLowerCase();
  const allowed = host === "fcm.googleapis.com" || host === "web.push.apple.com"
    || host === "push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com")
    || host.endsWith(".notify.windows.com");
  if (!allowed || endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.hash || (endpoint.port && endpoint.port !== "443")) {
    throw new HttpError(400, "UNSUPPORTED_PUSH_ENDPOINT", "This push service is not supported. Use a compatible Chrome, Edge, Firefox or Safari browser. Private-network and arbitrary server endpoints are not allowed.");
  }
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value.keys.p256dh) || !/^[A-Za-z0-9_-]+={0,2}$/.test(value.keys.auth)) throw new HttpError(400, "INVALID_PUSH_KEYS", "The browser returned invalid subscription keys.");
  const publicKey = Buffer.from(value.keys.p256dh, "base64url"), auth = Buffer.from(value.keys.auth, "base64url");
  if (publicKey.length !== 65 || publicKey[0] !== 4 || auth.length !== 16) throw new HttpError(400, "INVALID_PUSH_KEYS", "The browser returned invalid subscription key sizes.");
  try { ECDH.convertKey(publicKey, "prime256v1"); }
  catch { throw new HttpError(400, "INVALID_PUSH_KEYS", "The browser returned an invalid P-256 public key."); }
  return { ...value, endpoint: endpoint.href };
}
