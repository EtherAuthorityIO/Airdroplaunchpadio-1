import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { Router } from 'wouter';
import { PublicProjectPage } from '../src/components/discovery';

const mocks = vi.hoisted(() => ({ detail: vi.fn(), recordView: vi.fn() }));

vi.mock('@clerk/react', () => ({ useUser: () => ({ user: null }) }));
vi.mock('wouter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('wouter')>();
  return { ...actual, useParams: () => ({ projectId: 'project-123' }) };
});
vi.mock('@workspace/api-client-react', () => ({
  getGetPublicProjectDetailQueryKey: (id: string) => ['/api/projects', id],
  useGetPublicProjectDetail: mocks.detail,
  useRecordProjectView: () => ({ mutate: mocks.recordView }),
}));

beforeEach(() => {
  mocks.detail.mockReset();
  mocks.recordView.mockReset();
  mocks.detail.mockReturnValue({ data: undefined, isLoading: true, isError: false, refetch: vi.fn() });
});

test('project details load automatically when the dedicated route opens', () => {
  render(<Router><PublicProjectPage /></Router>);
  expect(mocks.detail).toHaveBeenCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }));
  expect(screen.getByTestId('status-project-detail-loading')).toBeInTheDocument();
  expect(screen.getByTestId('link-project-back')).toHaveAttribute('href', '/discover');
});
