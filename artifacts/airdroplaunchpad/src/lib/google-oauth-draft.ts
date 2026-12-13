export interface GoogleSignupDraft {
  countryCode: string;
  referralCode?: string;
  referralSource?: "referral_link" | "user_edited";
}

const GOOGLE_SIGNUP_DRAFT_KEY = "airdrop-launchpad-google-signup-draft";

export function storeGoogleSignupDraft(draft: GoogleSignupDraft): boolean {
  try {
    const countryCode = draft.countryCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) return false;
    const referralCode = draft.referralCode?.trim().slice(0, 64);
    window.sessionStorage.setItem(GOOGLE_SIGNUP_DRAFT_KEY, JSON.stringify({
      countryCode,
      ...(referralCode ? { referralCode } : {}),
      ...(referralCode && draft.referralSource ? { referralSource: draft.referralSource } : {}),
    } satisfies GoogleSignupDraft));
    return true;
  } catch {
    return false;
  }
}

export function readGoogleSignupDraft(): GoogleSignupDraft | null {
  try {
    const value = window.sessionStorage.getItem(GOOGLE_SIGNUP_DRAFT_KEY);
    if (!value) return null;
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || !("countryCode" in parsed)) return null;
    const countryCode = parsed.countryCode;
    if (typeof countryCode !== "string" || !/^[A-Z]{2}$/.test(countryCode)) return null;
    const referralCode = "referralCode" in parsed && typeof parsed.referralCode === "string"
      ? parsed.referralCode.trim().slice(0, 64)
      : undefined;
    const referralSource = "referralSource" in parsed
      && (parsed.referralSource === "referral_link" || parsed.referralSource === "user_edited")
      ? parsed.referralSource
      : undefined;
    return {
      countryCode,
      ...(referralCode ? { referralCode } : {}),
      ...(referralCode && referralSource ? { referralSource } : {}),
    };
  } catch {
    return null;
  }
}

export function clearGoogleSignupDraft(): void {
  try {
    window.sessionStorage.removeItem(GOOGLE_SIGNUP_DRAFT_KEY);
  } catch {
    // Storage can be disabled; a stale draft is validated again on every exchange.
  }
}
