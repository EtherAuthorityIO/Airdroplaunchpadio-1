import { render } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import PlatformVisitTracker, { __resetPlatformVisitTracker } from '../src/components/platform-visit-tracker';

const mocks = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({ recordPlatformVisit: mocks.record }));
beforeEach(() => { __resetPlatformVisitTracker(); mocks.record.mockReset(); });

test('StrictMode mount sends one visit and failures stay silent', async () => {
  mocks.record.mockRejectedValue(new Error('offline'));
  render(<StrictMode><Router><PlatformVisitTracker /></Router></StrictMode>);
  await Promise.resolve();
  expect(mocks.record).toHaveBeenCalledTimes(1);
});
