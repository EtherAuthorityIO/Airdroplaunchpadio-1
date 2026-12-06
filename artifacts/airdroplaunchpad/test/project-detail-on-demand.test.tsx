import { fireEvent, render, screen } from '@testing-library/react';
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

test('project detail API stays disabled until the user requests campaign details', () => {
  render(<Router><PublicProjectPage /></Router>);
  expect(screen.getByRole('heading', { name: 'Project and campaign details' })).toBeInTheDocument();
  expect(screen.getByTestId('button-load-project-details')).toBeInTheDocument();
  expect(mocks.detail).toHaveBeenCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: false }) }));
  expect(screen.queryByTestId('status-project-detail-loading')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('button-load-project-details'));
  expect(mocks.detail).toHaveBeenLastCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }));
  expect(screen.getByTestId('status-project-detail-loading')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('button-collapse-project-details'));
  expect(screen.getByTestId('button-load-project-details')).toBeInTheDocument();
  expect(mocks.detail).toHaveBeenLastCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: false }) }));
  fireEvent.click(screen.getByTestId('button-load-project-details'));
  expect(mocks.detail).toHaveBeenLastCalledWith('project-123', expect.objectContaining({ query: expect.objectContaining({ enabled: true }) }));
});
