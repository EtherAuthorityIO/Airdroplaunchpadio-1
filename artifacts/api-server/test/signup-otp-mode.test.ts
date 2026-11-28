import { test } from "node:test";
import assert from "node:assert/strict";
import { isDevelopmentSignupOtpLogEnabled } from "../src/lib/signup-otp-mode";

test("temporary signup OTP logging requires the explicit development flag", () => {
  assert.equal(isDevelopmentSignupOtpLogEnabled({
    APP_ENV: "development",
    NODE_ENV: "development",
    DEV_SIGNUP_OTP_LOG: "true",
  }), true);

  for (const env of [
    { APP_ENV: "production", NODE_ENV: "production", DEV_SIGNUP_OTP_LOG: "true" },
    { APP_ENV: "staging", NODE_ENV: "production", DEV_SIGNUP_OTP_LOG: "true" },
    { APP_ENV: "development", NODE_ENV: "production", DEV_SIGNUP_OTP_LOG: "true" },
    { APP_ENV: "development", NODE_ENV: "test", DEV_SIGNUP_OTP_LOG: "true" },
    { APP_ENV: "development", NODE_ENV: "development", DEV_SIGNUP_OTP_LOG: "false" },
    { APP_ENV: "development", NODE_ENV: "development", DEV_SIGNUP_OTP_LOG: undefined },
  ]) {
    assert.equal(isDevelopmentSignupOtpLogEnabled(env), false);
  }
});
