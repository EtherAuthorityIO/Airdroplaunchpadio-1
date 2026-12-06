import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newsletterCapability,
  newsletterConfirmationUrl,
  newsletterEmailHash,
  newsletterSecret,
  newsletterUnsubscribeUrl,
  trustedEmailOrigin,
  verifyNewsletterCapability,
} from "../src/lib/newsletter-security";

test("newsletter capability tokens are scoped to purpose, subject and confirmation version", () => {
  const secret = "test-session-secret-that-is-long-enough-123";
  const token = newsletterCapability(secret, "confirmation", "subscriber-1", 2);
  assert.equal(token.length, 64);
  assert.equal(verifyNewsletterCapability(secret, "confirmation", "subscriber-1", token, 2), true);
  assert.equal(verifyNewsletterCapability(secret, "confirmation", "subscriber-1", token, 3), false);
  assert.equal(verifyNewsletterCapability(secret, "unsubscribe", "subscriber-1", token, 2), false);
  assert.equal(verifyNewsletterCapability(secret, "confirmation", "subscriber-2", token, 2), false);
});

test("newsletter email hashes are stable without exposing canonical addresses", () => {
  const hash = newsletterEmailHash("test-session-secret-that-is-long-enough-123", "person@example.com");
  assert.equal(hash, newsletterEmailHash("test-session-secret-that-is-long-enough-123", "person@example.com"));
  assert.notEqual(hash, "person@example.com");
  assert.notEqual(hash, newsletterEmailHash("test-session-secret-that-is-long-enough-123", "other@example.com"));
});

test("newsletter links encode opaque capabilities on the trusted origin", () => {
  assert.equal(
    newsletterConfirmationUrl("https://airdroplaunchpad.com", "subscriber-1", 3, "a".repeat(64)),
    `https://airdroplaunchpad.com/api/newsletter/confirm?subscriberId=subscriber-1&version=3&token=${"a".repeat(64)}`,
  );
  const unsubscribe = new URL(newsletterUnsubscribeUrl("https://airdroplaunchpad.com", "account", "user/one", "b".repeat(64)));
  assert.equal(unsubscribe.origin, "https://airdroplaunchpad.com");
  assert.equal(unsubscribe.searchParams.get("subjectType"), "account");
  assert.equal(unsubscribe.searchParams.get("subjectId"), "user/one");
});

test("trusted email origin uses configured HTTPS site and refuses missing secrets", () => {
  const previous = { APP_ENV: process.env.APP_ENV, PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL, ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS, SESSION_SECRET: process.env.SESSION_SECRET };
  try {
    process.env.APP_ENV = "production";
    process.env.PUBLIC_SITE_URL = "https://airdroplaunchpad.com";
    process.env.ALLOWED_ORIGINS = "https://airdroplaunchpad.com";
    process.env.SESSION_SECRET = "configured-secret-for-newsletter-tests-123";
    assert.equal(trustedEmailOrigin({ get: () => undefined } as never), "https://airdroplaunchpad.com");
    assert.equal(newsletterSecret(), process.env.SESSION_SECRET);
    process.env.SESSION_SECRET = "";
    assert.throws(() => newsletterSecret(), /Newsletter verification is not configured/);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
