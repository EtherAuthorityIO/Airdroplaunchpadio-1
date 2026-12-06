export type OtpPurpose = "registration" | "login" | "password_reset" | "email_change" | "wallet_change" | "security";

const purposeLabels: Record<OtpPurpose, string> = {
  registration: "Confirm your email before registration",
  login: "Verify your sign-in",
  password_reset: "Verify your password reset",
  email_change: "Confirm your email address change",
  wallet_change: "Confirm your wallet address change",
  security: "Verify your security-sensitive request",
};

export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

export function renderOtpEmail(purpose: OtpPurpose, code: string, details?: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("A six-digit verification code is required.");
  const title = purposeLabels[purpose];
  const warning = "Never share this code. Our support team will never ask for it. If you did not request this, ignore this email; no change is authorized by receiving it.";
  return {
    subject: `Airdrop Launchpad — ${title}`,
    text: `Airdrop Launchpad\n${title}\n\nYour verification code: ${code}\nValid for 10 minutes. Use it only once for this request.${details ? `\n${details}` : ""}\n\n${warning}`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f1f5f9;color:#172f45;font-family:Arial,sans-serif"><div style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border-radius:16px"><p style="color:#176b64;font-size:12px;font-weight:bold;letter-spacing:2px">AIRDROP LAUNCHPAD</p><h1 style="font-size:24px">${escapeEmailHtml(title)}</h1><p>Use the following code to verify this request:</p><p style="padding:20px;background:#edf6f3;border-radius:12px;font-size:32px;font-weight:bold;letter-spacing:8px;text-align:center">${code}</p><p>Expires in <strong>10 minutes</strong>. Valid for one use only.</p>${details ? `<p style="overflow-wrap:anywhere">${escapeEmailHtml(details)}</p>` : ""}<hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0"><p style="font-size:12px;line-height:1.6;color:#475569">${warning}</p><p style="font-size:11px;color:#64748b">Airdrop Launchpad · airdroplaunchpad.com account security</p></div></body></html>`,
  };
}

export function renderNewsletterConfirmationEmail(confirmationUrl: string) {
  const parsed = new URL(confirmationUrl);
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("A trusted confirmation link is required.");
  }
  const safeUrl = escapeEmailHtml(parsed.href);
  return {
    subject: "Airdrop Launchpad — confirm newsletter subscription",
    text: `Airdrop Launchpad\n\nConfirm your newsletter subscription by opening this link:\n${parsed.href}\n\nThe link expires in 24 hours. If you did not request this, ignore this email; no subscription will be activated.`,
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f1f5f9;color:#172f45;font-family:Arial,sans-serif"><div style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border-radius:16px"><p style="color:#176b64;font-size:12px;font-weight:bold;letter-spacing:2px">AIRDROP LAUNCHPAD</p><h1 style="font-size:24px">Confirm your newsletter subscription</h1><p>Confirm your request to receive airdrop updates, new project announcements, important alerts, and platform news.</p><p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;padding:14px 20px;border-radius:10px;background:#176b64;color:#fff;font-weight:bold;text-decoration:none">Confirm subscription</a></p><p>The link expires in <strong>24 hours</strong>. No subscription will be activated unless you confirm.</p><hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0"><p style="font-size:12px;line-height:1.6;color:#475569">If you did not request this, ignore the email. Do not forward the link; it confirms control of this email address.</p><p style="font-size:11px;color:#64748b">Airdrop Launchpad · airdroplaunchpad.com</p></div></body></html>`,
  };
}
