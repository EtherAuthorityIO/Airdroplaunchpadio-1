import { expect, test } from 'vitest';
import { panelAccessFailureFrom } from '../src/lib/panel-access-error';

test('treats a server-rejected browser session as sign-in recovery, not an outage', () => {
  expect(panelAccessFailureFrom({
    status: 401,
    data: { error: { code: 'AUTHENTICATION_REQUIRED' } },
  })).toBe('authentication');
  expect(panelAccessFailureFrom({ status: 401 })).toBe('authentication');
  expect(panelAccessFailureFrom({ data: { error: { code: 'AUTHENTICATION_REQUIRED' } } })).toBe('authentication');
});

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
