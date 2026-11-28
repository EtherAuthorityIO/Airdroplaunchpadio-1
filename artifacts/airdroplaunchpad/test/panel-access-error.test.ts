import { expect, test } from 'vitest';
import { panelAccessFailureFrom } from '../src/lib/panel-access-error';

test('routes missing signup verification to recovery instead of treating it as a role denial', () => {
  expect(panelAccessFailureFrom({
    status: 403,
    data: { error: { code: 'SIGNUP_EMAIL_OTP_REQUIRED' } },
  })).toBe('signup_otp');
});

test('keeps actual role denials separate from service errors', () => {
  expect(panelAccessFailureFrom({
    status: 403,
    data: { error: { code: 'PANEL_ACCESS_DENIED' } },
  })).toBe('denied');
  expect(panelAccessFailureFrom({ status: 503, message: 'Service unavailable' })).toBe('service');
});
