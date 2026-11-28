import { randomUUID } from "node:crypto";
import { ReplitConnectors } from "@replit/connectors-sdk";
import type { EmailSetting } from "@workspace/db";

type ResendDomain = { name?: unknown; status?: unknown };
type ResendDomainResponse = { data?: unknown };
type ResendBatchResponse = { data?: unknown };

export type EmailProviderConnection = "ready" | "send_only" | "invalid" | "unavailable";

export interface EmailProviderStatus {
  connection: EmailProviderConnection;
  senderDomain: string | null;
  senderVerified: boolean;
  message: string;
}

export interface EmailToSend {
  email: string;
  subject: string;
  body: string;
}

export class ResendDeliveryError extends Error {
  constructor(
    public readonly status: number,
    public readonly category: "invalid_credentials" | "provider_rejected" | "invalid_response" | "unavailable",
  ) {
    super("Email delivery was not accepted.");
  }
}

const connectors = new ReplitConnectors();

function senderDomain(settings: EmailSetting | undefined): string | null {
  const sender = settings?.senderEmail?.trim().toLowerCase();
  if (!sender) return null;
  const at = sender.lastIndexOf("@");
  return at > 0 && at < sender.length - 1 ? sender.slice(at + 1) : null;
}

function formatFrom(settings: EmailSetting): string {
  const name = settings.senderName?.trim().replace(/[\r\n"<>]/g, "");
  if (!name || !settings.senderEmail) throw new ResendDeliveryError(0, "provider_rejected");
  return `${name} <${settings.senderEmail}>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function errorText(body: unknown): string {
  if (typeof body !== "object" || body === null) return "";
  const record = body as Record<string, unknown>;
  return [record.message, record.name, record.error]
    .filter((item): item is string => typeof item === "string")
    .join(" ")
    .toLowerCase();
}

export async function getResendStatus(settings?: EmailSetting): Promise<EmailProviderStatus> {
  const domain = senderDomain(settings);
  try {
    const response = await connectors.proxy("resend", "/domains?limit=100", { method: "GET" });
    const body = await readJson(response) as ResendDomainResponse | null;
    const message = errorText(body);

    if (response.status === 400 && message.includes("api key") && message.includes("invalid")) {
      return {
        connection: "invalid",
        senderDomain: domain,
        senderVerified: false,
        message: "The connected Resend credential was rejected. Reconnect it before sending email.",
      };
    }
    if (response.status === 401 && (message.includes("restricted_api_key") || message.includes("full_access"))) {
      return {
        connection: "send_only",
        senderDomain: domain,
        senderVerified: false,
        message: "This Resend connection can send only; sender-domain status cannot be checked here.",
      };
    }
    if (!response.ok) {
      return {
        connection: "unavailable",
        senderDomain: domain,
        senderVerified: false,
        message: "Resend could not confirm the sender-domain status.",
      };
    }

    const domains = Array.isArray(body?.data) ? body.data as ResendDomain[] : [];
    const verified = !!domain && domains.some((item) =>
      typeof item.name === "string"
      && item.name.toLowerCase() === domain
      && item.status === "verified",
    );
    return {
      connection: "ready",
      senderDomain: domain,
      senderVerified: verified,
      message: !settings?.senderEmail
        ? "Choose a sender address in Email Settings."
        : verified
          ? "The sender domain is verified and ready."
          : "Verify this sender domain in Resend before sending.",
    };
  } catch {
    return {
      connection: "unavailable",
      senderDomain: domain,
      senderVerified: false,
      message: "Resend is currently unavailable. No email was sent.",
    };
  }
}

export async function sendSignupOtpEmail(
  settings: EmailSetting,
  recipient: string,
  code: string,
): Promise<void> {
  const response = await connectors.proxy("resend", "/emails", {
    method: "POST",
    headers: { "Idempotency-Key": `drop-connect-signup-otp-${randomUUID()}` },
    body: {
      from: formatFrom(settings),
      to: recipient,
      subject: "Verify your Drop Connect email",
      text: `Your Drop Connect verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
      html: `<p>Your Drop Connect verification code is:</p><p style="font-size:24px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>It expires in 10 minutes. If you did not request this code, you can ignore this email.</p>`,
      ...(settings.replyToEmail ? { reply_to: settings.replyToEmail } : {}),
    },
  });
  const body = await readJson(response);
  if (!response.ok) throw new ResendDeliveryError(response.status, classifyError(response.status, body));
}

export async function sendWalletAddressChangeOtpEmail(
  settings: EmailSetting,
  recipient: string,
  code: string,
  networkName: string,
  pendingAddress: string,
): Promise<void> {
  const response = await connectors.proxy("resend", "/emails", {
    method: "POST",
    headers: { "Idempotency-Key": `drop-connect-wallet-otp-${randomUUID()}` },
    body: {
      from: formatFrom(settings),
      to: recipient,
      subject: `Confirm your ${networkName} wallet change`,
      text: `Your Drop Connect code to change the saved ${networkName} wallet is ${code}. It expires in 10 minutes. New address: ${pendingAddress}. If you did not request this change, ignore this email and keep your current wallet.`,
      html: `<p>Your Drop Connect code to change the saved <strong>${escapeHtml(networkName)}</strong> wallet is:</p><p style="font-size:24px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p><p>New address: <code>${escapeHtml(pendingAddress)}</code></p><p>It expires in 10 minutes. If you did not request this change, ignore this email and keep your current wallet.</p>`,
      ...(settings.replyToEmail ? { reply_to: settings.replyToEmail } : {}),
    },
  });
  const body = await readJson(response);
  if (!response.ok) throw new ResendDeliveryError(response.status, classifyError(response.status, body));
}

export async function sendResendBatch(
  settings: EmailSetting,
  messages: EmailToSend[],
  idempotencyKey: string,
): Promise<Array<{ id: string }>> {
  if (messages.length < 1 || messages.length > 100) {
    throw new ResendDeliveryError(0, "provider_rejected");
  }
  const response = await connectors.proxy("resend", "/emails/batch", {
    method: "POST",
    headers: { "Idempotency-Key": idempotencyKey },
    body: {
      emails: messages.map((message) => ({
        from: formatFrom(settings),
        to: message.email,
        subject: message.subject,
        text: message.body,
        html: `<div style="font-family:Arial,sans-serif;white-space:pre-wrap">${escapeHtml(message.body)}</div>`,
        ...(settings.replyToEmail ? { reply_to: settings.replyToEmail } : {}),
      })),
    },
  });
  const body = await readJson(response) as ResendBatchResponse | null;
  if (!response.ok) throw new ResendDeliveryError(response.status, classifyError(response.status, body));
  if (!Array.isArray(body?.data) || body.data.length !== messages.length) {
    throw new ResendDeliveryError(response.status, "invalid_response");
  }
  const result = body.data as Array<{ id?: unknown }>;
  if (result.some((item) => typeof item.id !== "string")) {
    throw new ResendDeliveryError(response.status, "invalid_response");
  }
  return result.map((item) => ({ id: item.id as string }));
}

function classifyError(status: number, body: unknown): ResendDeliveryError["category"] {
  const message = errorText(body);
  if (status === 400 && message.includes("api key") && message.includes("invalid")) return "invalid_credentials";
  if (status >= 500 || status === 429) return "unavailable";
  return "provider_rejected";
}
