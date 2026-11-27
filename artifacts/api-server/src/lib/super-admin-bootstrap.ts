import { normalizeEmailAddress } from "./email-address";

export function isConfiguredSuperAdminEmail(
  verifiedNormalizedEmail: string,
  configuredEmail: string | undefined = process.env.SUPER_ADMIN_EMAIL,
): boolean {
  if (!configuredEmail?.trim()) return false;
  try {
    return normalizeEmailAddress(configuredEmail) === verifiedNormalizedEmail;
  } catch {
    return false;
  }
}
