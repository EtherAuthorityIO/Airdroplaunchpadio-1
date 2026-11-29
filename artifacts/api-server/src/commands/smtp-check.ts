import { randomUUID } from "node:crypto";
import { getEmailProviderStatus, getEmailSender, sendApplicationEmail, sanitizeSmtpError } from "../lib/email-delivery";
import { logger } from "../lib/logger";

// Run explicitly; no startup test, automatic emails or public diagnostic endpoint.
const status = await getEmailProviderStatus();
if (!status.authenticated) {
  logger.error({ connection: status.connection }, status.message);
  process.exitCode = 1;
} else {
  logger.info("Hostinger TLS and authentication accepted. No inbox receipt has been confirmed.");
  if (process.argv.includes("--send-test")) {
    const reference = randomUUID();
    const text = `Airdrop Launchpad SMTP delivery check\n\nReference: ${reference}\n\nThis is a real, self-addressed delivery test. It contains no verification code and authorizes no account action. Confirm receipt of this reference in the mailbox before marking inbox delivery as verified. Clerk-owned authentication emails use a separate service.`;
    try {
      const result = await sendApplicationEmail(undefined, {
        email: getEmailSender().senderEmail,
        subject: "Airdrop Launchpad — SMTP delivery check",
        text, html: `<div style="font-family:Arial,sans-serif;max-width:560px;padding:24px;margin:auto"><h1>Airdrop Launchpad</h1><h2>SMTP delivery check</h2><p>Reference: ${reference}</p><p>This is a real, self-addressed test, not an OTP. It authorizes no account action.</p><p>Confirm mailbox receipt before marking email delivery as verified. Clerk authentication emails are separate.</p></div>`,
      });
      logger.info({ messageId: result.id, reference }, "SMTP accepted the test email. Inbox receipt remains unconfirmed.");
    } catch (error) {
      logger.error({ category: sanitizeSmtpError(error).category }, "SMTP did not confirm acceptance of the test email.");
      process.exitCode = 1;
    }
  }
}
