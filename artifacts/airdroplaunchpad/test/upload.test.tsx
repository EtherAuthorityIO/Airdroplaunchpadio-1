import { afterEach, expect, test, vi } from 'vitest';
import { uploadSignedImage } from '../src/lib/upload';

afterEach(() => {
  window.removeEventListener('airdrop-launchpad:action-error', captureError);
  vi.unstubAllGlobals();
});

let capturedError: unknown;
const captureError = (event: Event) => {
  capturedError = (event as CustomEvent<{ error: unknown }>).detail.error;
};

test('signed asset upload reports the actual HTTP failure to global feedback', async () => {
  capturedError = null;
  window.addEventListener('airdrop-launchpad:action-error', captureError);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: false,
    status: 503,
    statusText: 'Service Unavailable',
  }));

  await expect(uploadSignedImage('/signed-upload', new File(['image'], 'logo.png', { type: 'image/png' }), 'logo'))
    .rejects.toThrow('HTTP 503 Service Unavailable');
  expect(capturedError).toBeInstanceOf(Error);
  expect((capturedError as Error).message).toContain('HTTP 503 Service Unavailable');
});
