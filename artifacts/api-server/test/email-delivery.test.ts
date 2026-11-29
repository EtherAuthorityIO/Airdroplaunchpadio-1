import { test } from "node:test";
import assert from "node:assert/strict";
import { generateEmailOtp } from "../src/lib/email-address";
import { smtpOptions, sanitizeSmtpError, EmailDeliveryError } from "../src/lib/email-delivery";
import { renderOtpEmail, type OtpPurpose } from "../src/lib/email-templates";

const env = { SMTP_USER: "sender@example.test", SMTP_PASSWORD: "test-only-not-a-real-credential" };

test("Hostinger SMTP requires authenticated port 465 with certificate validation and no logging", () => {
  const options = smtpOptions(env);
  assert.equal(options.host, "smtp.hostinger.com");
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(options.tls.rejectUnauthorized, true);
  assert.equal(options.tls.minVersion, "TLSv1.2");
  assert.equal(options.debug, false);
  assert.equal(options.logger, false);
  assert.equal(options.disableFileAccess, true);
  assert.equal(options.disableUrlAccess, true);
});

test("missing credentials, insecure ports and unexpected hosts fail closed", () => {
  for (const options of [
    {}, { SMTP_USER: env.SMTP_USER }, { ...env, SMTP_PORT: "587" },
    { ...env, SMTP_HOST: "example.test" }, { ...env, SMTP_USER: "bad\r\nBcc: victim@example.test" },
  ]) assert.throws(() => smtpOptions(options), EmailDeliveryError);
});

test("SMTP exceptions cannot leak their original credential or message contents", () => {
  for (const code of ["EAUTH", "EENVELOPE", "ESOCKET"]) {
    const unsafe = { code, message: "sensitive SMTP response", auth: env, response: "private message" };
    const safe = sanitizeSmtpError(unsafe);
    assert.equal(safe.message, "Email delivery was not accepted.");
    assert.ok(!JSON.stringify(safe).includes("sensitive"));
    assert.ok(!JSON.stringify(safe).includes(env.SMTP_PASSWORD));
    assert.equal("cause" in safe, false);
  }
});

test("six branded OTP templates include purpose, expiry, one-use and security warnings", () => {
  const code = generateEmailOtp();
  for (const purpose of ["registration", "login", "password_reset", "email_change", "wallet_change", "security"] as OtpPurpose[]) {
    const email = renderOtpEmail(purpose, code, '<script>alert("unsafe")</script>');
    assert.match(email.subject, /Airdrop Launchpad/);
    assert.ok(email.text.includes(code));
    assert.match(email.text, /10 minutes/);
    assert.match(email.text, /once/);
    assert.match(email.text, /Never share/);
    assert.ok(!email.html.includes("<script>"));
    assert.ok(email.html.includes("&lt;script&gt;"));
  }
  assert.throws(() => renderOtpEmail("registration", "<script>"));
});
