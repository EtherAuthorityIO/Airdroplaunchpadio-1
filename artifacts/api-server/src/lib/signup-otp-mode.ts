export interface SignupOtpModeEnvironment {
  APP_ENV?: string;
  NODE_ENV?: string;
  DEV_SIGNUP_OTP_LOG?: string;
}

export function isDevelopmentSignupOtpLogEnabled(
  env: SignupOtpModeEnvironment,
): boolean {
  // This temporary fallback must never be enabled by production or test processes.
  return env.APP_ENV === "development"
    && env.NODE_ENV === "development"
    && env.DEV_SIGNUP_OTP_LOG === "true";
}

export function developmentSignupOtpPreview(
  env: SignupOtpModeEnvironment,
  code: string,
  expiresAt: Date,
) {
  return isDevelopmentSignupOtpLogEnabled(env)
    ? { developmentOtp: { code, expiresAt: expiresAt.toISOString() } }
    : {};
}
