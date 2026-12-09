import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateOnboardingGate,
  findMatchingOfficialTelegramGroupTask,
  generateTelegramVerificationToken,
  getTelegramBotReadiness,
  hashTelegramVerificationToken,
  isActiveTelegramMemberStatus,
  isValidTelegramGroupUrl,
  isValidTelegramWebhookUrl,
  normalizeTelegramUrlForMatch,
  checkTelegramGroupMembership,
  registerTelegramWebhook,
  verifyTelegramWebhookSecret,
} from "../src/lib/telegram-onboarding";

const settings = {
  onboardingEnabled: true,
  telegramVerificationRequired: true,
  accountConfirmationRequired: true,
  existingUserPolicy: "grandfathered" as const,
  existingUserCutoffAt: new Date("2026-12-01T00:00:00.000Z"),
  officialGroupUrl: "https://t.me/airdropLaunchpad",
  officialGroupChatId: "-1001234567890",
  botUsername: "LaunchpadVerifyBot",
};

test("grandfathers accounts registered before the configured cutoff by default", () => {
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-11-30T23:59:59.000Z") }, settings, null, true), "grandfathered");
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-12-01T00:00:01.000Z") }, settings, null, true), "required");
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-12-01T00:00:01.000Z") }, settings, null, false), "disabled");
});

test("completed, administrator, and explicitly disabled onboarding gates are respected", () => {
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-12-02T00:00:00.000Z") }, settings, { onboardingCompletedAt: new Date(), grandfatheredAt: null }, false), "completed");
  assert.equal(evaluateOnboardingGate({ role: "admin", createdAt: new Date("2026-12-02T00:00:00.000Z") }, settings, null, false), "grandfathered");
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-12-02T00:00:00.000Z") }, { ...settings, onboardingEnabled: false }, null), "disabled");
  assert.equal(evaluateOnboardingGate({ role: "user", createdAt: new Date("2026-12-02T00:00:00.000Z") }, { ...settings, telegramVerificationRequired: false, accountConfirmationRequired: false }, null), "disabled");
});

test("verification tokens are random, opaque, and stored as one-way hashes", () => {
  const first = generateTelegramVerificationToken();
  const second = generateTelegramVerificationToken();
  assert.notEqual(first.rawToken, second.rawToken);
  assert.notEqual(first.tokenHash, first.rawToken);
  assert.equal(first.tokenHash, hashTelegramVerificationToken(first.rawToken));
  assert.match(first.rawToken, /^v_[A-Za-z0-9_-]{30,}$/);
  assert.equal(first.tokenHint, first.rawToken.slice(-6));
});

test("only safe Telegram group URLs are accepted and URLs normalize for exact task matching", () => {
  assert.equal(isValidTelegramGroupUrl("https://t.me/airdropLaunchpad"), true);
  assert.equal(isValidTelegramGroupUrl("https://telegram.me/airdropLaunchpad/"), true);
  assert.equal(isValidTelegramGroupUrl("http://t.me/airdropLaunchpad"), false);
  assert.equal(isValidTelegramGroupUrl("https://user@t.me/airdropLaunchpad"), false);
  assert.equal(isValidTelegramGroupUrl("https://example.com/group"), false);
  assert.equal(isValidTelegramGroupUrl("javascript:alert(1)"), false);
  assert.equal(normalizeTelegramUrlForMatch("https://t.me/AirdropLaunchpad/"), "t.me/airdroplaunchpad");
});

test("webhook URL must be the public HTTPS Telegram endpoint", () => {
  assert.equal(isValidTelegramWebhookUrl("https://app.example.com/api/telegram/webhook"), true);
  assert.equal(isValidTelegramWebhookUrl("http://app.example.com/api/telegram/webhook"), false);
  assert.equal(isValidTelegramWebhookUrl("https://app.example.com/other"), false);
  assert.equal(isValidTelegramWebhookUrl("https://user@app.example.com/api/telegram/webhook"), false);
  assert.equal(isValidTelegramWebhookUrl(undefined), false);
});

test("automatic task matching never verifies a different Telegram task", () => {
  const tasks = [
    { id: "join-official", type: "telegram_group", url: "https://t.me/official" },
    { id: "join-partner", type: "telegram_group", url: "https://t.me/partner" },
    { id: "follow-x", type: "x", url: "https://x.com/example" },
  ];
  assert.equal(findMatchingOfficialTelegramGroupTask(tasks, "https://t.me/official/")?.id, "join-official");
  assert.equal(findMatchingOfficialTelegramGroupTask(tasks, "https://t.me/unknown"), null);
  assert.equal(findMatchingOfficialTelegramGroupTask(tasks, ""), null);
});

test("membership statuses distinguish active, restricted non-member, and left users", () => {
  assert.equal(isActiveTelegramMemberStatus("member"), true);
  assert.equal(isActiveTelegramMemberStatus("administrator"), true);
  assert.equal(isActiveTelegramMemberStatus("creator"), true);
  assert.equal(isActiveTelegramMemberStatus("restricted", true), true);
  assert.equal(isActiveTelegramMemberStatus("restricted", false), false);
  assert.equal(isActiveTelegramMemberStatus("left"), false);
  assert.equal(isActiveTelegramMemberStatus("kicked"), false);
});

test("membership lookup calls Telegram with the linked account ID and rejects unsafe IDs", async () => {
  let observedBody = "";
  const fetchImpl = async (_url: string, init?: { body?: string }) => {
    observedBody = init?.body ?? "";
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, result: { status: "restricted", is_member: true } }),
    };
  };
  const result = await checkTelegramGroupMembership("bot-token", "-100123", "77441122", fetchImpl);
  assert.deepEqual(result, { ok: true, isMember: true, status: "restricted" });
  assert.deepEqual(JSON.parse(observedBody), { chat_id: "-100123", user_id: 77441122 });
  const invalid = await checkTelegramGroupMembership("bot-token", "-100123", "9007199254740992", fetchImpl);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, "error");
  assert.match(invalid.errorMessage ?? "", /invalid user ID/i);
});

test("webhook registration sends only the configured URL and secret to Telegram", async () => {
  let observedUrl = "";
  let observedBody = "";
  const fetchImpl = async (url: string, init?: { body?: string }) => {
    observedUrl = url;
    observedBody = init?.body ?? "";
    return { ok: true, status: 200, json: async () => ({ ok: true, result: true }) };
  };
  const result = await registerTelegramWebhook(
    "123:private-token",
    "secret_token_123",
    "https://app.example.com/api/telegram/webhook",
    fetchImpl,
  );
  assert.deepEqual(result, { webhookUrl: "https://app.example.com/api/telegram/webhook" });
  assert.match(observedUrl, /setWebhook$/);
  assert.deepEqual(JSON.parse(observedBody), {
    url: "https://app.example.com/api/telegram/webhook",
    secret_token: "secret_token_123",
    allowed_updates: ["message"],
    drop_pending_updates: false,
  });
});

test("webhook secret comparison rejects missing and unequal secrets", () => {
  assert.equal(verifyTelegramWebhookSecret("secret", "secret"), true);
  assert.equal(verifyTelegramWebhookSecret("not-secret", "secret"), false);
  assert.equal(verifyTelegramWebhookSecret(undefined, "secret"), false);
  assert.equal(verifyTelegramWebhookSecret("secret", undefined), false);
});

test("live verification readiness requires server-only bot and webhook secrets plus group settings", () => {
  const ready = getTelegramBotReadiness({ officialGroupUrl: "https://t.me/official", officialGroupChatId: "-10012345", botUsername: "@VerifyBot" });
  assert.equal(ready.botTokenConfigured, Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()));
  assert.equal(ready.webhookSecretConfigured, Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim()));
  assert.equal(ready.webhookUrlConfigured, isValidTelegramWebhookUrl(process.env.TELEGRAM_WEBHOOK_URL));
  assert.equal(ready.officialGroupConfigured, true);
  assert.equal(ready.botUsernameConfigured, true);
  assert.equal(ready.readyForLiveVerification, ready.botTokenConfigured && ready.webhookSecretConfigured && ready.webhookUrlConfigured);
});
