import { expect, test } from 'vitest';
import { safeErrorDetails } from '../src/lib/error-feedback';

test('user-facing error details preserve useful API fields while redacting secrets', () => {
  const details = safeErrorDetails({
    data: { error: {
      message: 'Request failed: Bearer abc.def.ghi and api_key=private-value',
      code: 'SERVICE_UNAVAILABLE',
      requestId: 'req-123',
    } },
    stack: 'sensitive stack data',
  });
  expect(details).toContain('Bearer [redacted]');
  expect(details).toContain('api_key=[redacted]');
  expect(details).toContain('Code: SERVICE_UNAVAILABLE');
  expect(details).toContain('Request ID: req-123');
  expect(details).not.toContain('abc.def.ghi');
  expect(details).not.toContain('private-value');
  expect(details).not.toContain('sensitive stack data');
});

test('unreadable values become a safe actionable summary', () => {
  expect(safeErrorDetails(null)).toBe('The request failed without a readable error message.');
});

test('JSON-style token and secret properties are redacted from messages', () => {
  const details = safeErrorDetails(new Error('Provider rejected {"accessToken":"secret-token","clientSecret":"secret-value"}'));
  expect(details).not.toContain('secret-token');
  expect(details).not.toContain('secret-value');
  expect(details).toContain('accessToken');
  expect(details).toContain('clientSecret');
});
