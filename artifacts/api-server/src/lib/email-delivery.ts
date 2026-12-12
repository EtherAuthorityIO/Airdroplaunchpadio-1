import nodemailer, { type Transporter } from "nodemailer";
import type { EmailSetting } from "@workspace/db";
import { escapeEmailHtml, renderNewsletterConfirmationEmail, renderOtpEmail } from "./email-templates";

export class EmailDeliveryError extends Error {
  constructor(public readonly category: "configuration_required" | "invalid_credentials" | "provider_rejected" | "unavailable") {
    // Do not retain the underlying SMTP exception: it may include credentials or message content.
    super("Email delivery was not accepted.");
  }
}

export type EmailSenderSettings = Pick<EmailSetting, "senderName" | "senderEmail" | "replyToEmail">;

export function getEmailSender(settings?: EmailSenderSettings) {
  return {
    senderName: settings?.senderName?.trim() || process.env.SMTP_FROM_NAME?.trim() || "Airdrop Launchpad",
    senderEmail: (process.env.SMTP_USER || "").trim().toLowerCase(),
    replyToEmail: settings?.replyToEmail ?? null,
  };
}

export function smtpOptions(env: NodeJS.ProcessEnv = process.env) {
  const host = env.SMTP_HOST || "smtp.hostinger.com";
  const port = Number(env.SMTP_PORT || "465");
  const user = (env.SMTP_USER || "").trim().toLowerCase();
  const pass = env.SMTP_PASSWORD;
  if (host !== "smtp.hostinger.com" || port !== 465 || !pass || !/^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/.test(user)) {
    throw new EmailDeliveryError("configuration_required");
  }
  return {
    host, port, secure: true,
    auth: { user, pass },
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" as const },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    logger: false as const, debug: false,
    disableFileAccess: true, disableUrlAccess: true,
  };
}

export function sanitizeSmtpError(error: unknown): EmailDeliveryError {
  if (error instanceof EmailDeliveryError) return error;
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  if (code === "EAUTH") return new EmailDeliveryError("invalid_credentials");
  if (code === "EENVELOPE" || code === "EMESSAGE") return new EmailDeliveryError("provider_rejected");
  return new EmailDeliveryError("unavailable");
}

function transport(): Transporter {
  return nodemailer.createTransport(smtpOptions());
}

export async function getEmailProviderStatus(settings?: EmailSenderSettings) {
  const senderDomain = getEmailSender(settings).senderEmail.split("@")[1] ?? null;
  try {
    const client = transport();
    try { await client.verify(); } finally { client.close(); }
    return {
      provider: "hostinger_smtp" as const, connection: "ready" as const, senderDomain, authenticated: true,
      message: "Hostinger accepted TLS and SMTP authentication. Inbox delivery is not verified by this check. Clerk authentication emails use Clerk's separate delivery service.",
    };
  } catch (error) {
    const safe = sanitizeSmtpError(error);
    return {
      provider: "hostinger_smtp" as const,
      connection: safe.category === "configuration_required" ? "unconfigured" as const
        : safe.category === "invalid_credentials" ? "invalid" as const : "unavailable" as const,
      senderDomain, authenticated: false,
      message: safe.category === "configuration_required" ? "Hostinger SMTP is not configured. Set SMTP_USER and add SMTP_PASSWORD securely; use smtp.hostinger.com with TLS on port 465."
        : safe.category === "invalid_credentials" ? "Hostinger rejected SMTP authentication. Update the SMTP password in Secrets."
        : "Hostinger SMTP could not be reached securely. No delivery was confirmed.",
    };
  }
}

export async function sendApplicationEmail(
  settings: EmailSenderSettings | undefined,
  message: { email: string; subject: string; text: string; html: string },
): Promise<{ id: string }> {
  const sender = getEmailSender(settings);
  let client: Transporter | undefined;
  try {
    if (/[\r\n]/.test(message.subject) || /[\r\n]/.test(sender.senderName)) {
      throw new EmailDeliveryError("provider_rejected");
    }
    client = transport();
    const result = await client.sendMail({
      from: { name: sender.senderName, address: sender.senderEmail },
      to: { address: message.email, name: "" },
      ...(sender.replyToEmail ? { replyTo: sender.replyToEmail } : {}),
      subject: message.subject, text: message.text, html: message.html,
    });
    if (!result.accepted?.length || result.rejected?.length || !result.messageId) {
      throw new EmailDeliveryError("provider_rejected");
    }
    // SMTP acceptance is not a delivery/read receipt.
    return { id: String(result.messageId) };
  } catch (error) {
    throw sanitizeSmtpError(error);
  } finally {
    client?.close();
  }
}

export async function sendSignupOtpEmail(settings: EmailSenderSettings | undefined, email: string, code: string) {
  return sendApplicationEmail(settings, { email, ...renderOtpEmail("registration", code) });
}

export async function sendPasswordResetOtpEmail(settings: EmailSenderSettings | undefined, email: string, code: string) {
  return sendApplicationEmail(settings, { email, ...renderOtpEmail("password_reset", code) });
}

export async function sendWalletAddressChangeOtpEmail(
  settings: EmailSenderSettings | undefined, email: string, code: string, network: string, address: string,
) {
  return sendApplicationEmail(settings, {
    email, ...renderOtpEmail("wallet_change", code, `Network: ${network}. New wallet address: ${address}.`),
  });
}

export async function sendAdminEmail(
  settings: EmailSenderSettings | undefined,
  email: string,
  subject: string,
  body: string,
  options?: { unsubscribeUrl?: string },
) {
  const unsubscribeText = options?.unsubscribeUrl ? `\n\nUnsubscribe from future marketing emails: ${options.unsubscribeUrl}` : "";
  const unsubscribeHtml = options?.unsubscribeUrl
    ? `<hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0"><p style="font-size:12px;color:#64748b">You are receiving this because this address subscribed to Airdrop Launchpad updates. <a href="${escapeEmailHtml(options.unsubscribeUrl)}">Unsubscribe</a></p>`
    : "";
  return sendApplicationEmail(settings, {
    email, subject, text: `${body}${unsubscribeText}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:24px"><h2>Airdrop Launchpad</h2><div style="white-space:pre-wrap">${escapeEmailHtml(body)}</div>${unsubscribeHtml}</div>`,
  });
}

export async function sendNewsletterConfirmationEmail(
  settings: EmailSenderSettings | undefined,
  email: string,
  confirmationUrl: string,
) {
  return sendApplicationEmail(settings, { email, ...renderNewsletterConfirmationEmail(confirmationUrl) });
}
