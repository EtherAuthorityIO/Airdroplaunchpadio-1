import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateEmailOtp,
  hashEmailOtp,
  hashRateLimitKey,
  normalizeEmailAddress,
  safeEqualHex,
} from "../src/lib/email-address";

test("normalizes Gmail dot, plus, case, and googlemail aliases", () => {
  const canonical = normalizeEmailAddress("Example.Name+campaign@gmail.com");
  assert.equal(canonical, "examplename@gmail.com");
  assert.equal(normalizeEmailAddress("examplename+2@googlemail.com"), canonical);
});

test("does not collapse plus addressing for non-Gmail domains", () => {
  assert.equal(normalizeEmailAddress("User+tag@Example.org"), "user+tag@example.org");
});

test("OTP values are six digits and their stored hash is email-bound", () => {
  const code = generateEmailOtp();
  assert.match(code, /^[0-9]{6}$/);
  const digest = hashEmailOtp("test-only-secret", "person@example.org", code);
  const sameDigest = hashEmailOtp("test-only-secret", "person@example.org", code);
  const otherEmail = hashEmailOtp("test-only-secret", "other@example.org", code);
  assert.equal(safeEqualHex(digest, sameDigest), true);
  assert.equal(safeEqualHex(digest, otherEmail), false);
  assert.notEqual(hashRateLimitKey("test-only-secret", "127.0.0.1"), "127.0.0.1");
});
