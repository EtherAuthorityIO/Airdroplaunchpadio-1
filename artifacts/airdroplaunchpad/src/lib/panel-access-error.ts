export type PanelAccessFailure = 'denied' | 'service' | 'signup_otp';

export function panelAccessFailureFrom(error: unknown): PanelAccessFailure {
  if (typeof error !== 'object' || error === null || !('data' in error)) return 'service';
  const data = error.data;
  if (typeof data !== 'object' || data === null || !('error' in data)) return 'service';
  const apiError = data.error;
  if (typeof apiError !== 'object' || apiError === null || !('code' in apiError)) return 'service';
  if (apiError.code === 'PANEL_ACCESS_DENIED') return 'denied';
  if (apiError.code === 'SIGNUP_EMAIL_OTP_REQUIRED' || apiError.code === 'COUNTRY_REQUIRED' || apiError.code === 'INVALID_COUNTRY') return 'signup_otp';
  return 'service';
}
