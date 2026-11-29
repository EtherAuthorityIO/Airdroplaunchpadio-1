import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    "password",
    "passcode",
    "code",
    "otp",
    "otpCode",
    "developmentOtp",
    "auth",
    "SMTP_PASSWORD",
    "*.code",
    "*.otp",
    "*.otpCode",
    "*.password",
    "*.pass",
    "token",
    "secret",
    "databaseUrl",
  ],
});
