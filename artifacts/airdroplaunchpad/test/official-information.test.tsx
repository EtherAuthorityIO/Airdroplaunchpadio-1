import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { OfficialInformationAdminResponse, OfficialInformationPublicResponse } from '@workspace/api-client-react';
import OfficialInformationAdmin from '../src/components/official-information-admin';
import OfficialInformationPage from '../src/pages/official-information';

const mocks = vi.hoisted(() => ({
  adminQuery: vi.fn(),
  publicQuery: vi.fn(),
  updateToken: vi.fn(),
  updateAirdrop: vi.fn(),
  updateRoadmap: vi.fn(),
  deleteRoadmap: vi.fn(),
  createUpload: vi.fn(),
  completeUpload: vi.fn(),
  invalidate: vi.fn(() => Promise.resolve()),
}));

vi.mock('@workspace/api-client-react', () => ({
  getGetAdminOfficialInformationQueryKey: () => ['/api/admin/official-information'],
  getGetPublicOfficialInformationQueryKey: () => ['/api/site/official-information'],
  useGetAdminOfficialInformation: mocks.adminQuery,
  useGetPublicOfficialInformation: mocks.publicQuery,
  useUpdateAdminOfficialTokenDetails: () => ({ mutate: mocks.updateToken, isPending: false }),
  useUpdateAdminOfficialAirdropDetails: () => ({ mutate: mocks.updateAirdrop, isPending: false }),
  useUpdateAdminOfficialRoadmap: () => ({ mutate: mocks.updateRoadmap, isPending: false }),
  useDeleteAdminOfficialRoadmap: () => ({ mutate: mocks.deleteRoadmap, isPending: false }),
  useCreateAdminOfficialRoadmapUpload: () => ({ mutateAsync: mocks.createUpload, isPending: false }),
  useCompleteAdminOfficialRoadmapUpload: () => ({ mutateAsync: mocks.completeUpload, isPending: false }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));

vi.mock('@/components/public-footer', () => ({
  default: () => <footer data-testid="mock-public-footer" />,
}));

const adminInfo: OfficialInformationAdminResponse = {
  roadmapTitle: '',
  roadmapFileName: null,
  roadmapIsActive: false,
  roadmapPreviewUrl: null,
  tokenDetailsHtml: '<p>Saved token draft</p>',
  tokenDetailsIsActive: false,
  airdropDetailsHtml: '<p>Saved airdrop draft</p>',
  airdropDetailsIsActive: false,
  version: 4,
  updatedAt: '2026-12-06T00:00:00.000Z',
};

const emptyPublicInfo: OfficialInformationPublicResponse = {
  roadmap: null,
  tokenDetails: null,
  airdropDetails: null,
};

function setupAdmin(data: OfficialInformationAdminResponse = adminInfo) {
  mocks.adminQuery.mockReturnValue({
    data,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setupAdmin();
  mocks.publicQuery.mockReturnValue({
    data: emptyPublicInfo,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  mocks.invalidate.mockResolvedValue(undefined);
  mocks.updateToken.mockImplementation((_variables, options) => { void options?.onSuccess?.(); });
  mocks.updateAirdrop.mockImplementation((_variables, options) => { void options?.onSuccess?.(); });
  mocks.updateRoadmap.mockImplementation((_variables, options) => { void options?.onSuccess?.(); });
  mocks.deleteRoadmap.mockImplementation((_variables, options) => { void options?.onSuccess?.(); });
  mocks.createUpload.mockResolvedValue({
    uploadId: '92d46ac3-e423-43e0-91ee-4b76f18b412a',
    uploadURL: 'https://storage.example.invalid/signed-upload',
    expiresAt: new Date('2026-12-06T00:15:00.000Z'),
  });
  mocks.completeUpload.mockResolvedValue(adminInfo);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('Admin saves published token information with the current version and refreshes both views', async () => {
  render(<OfficialInformationAdmin />);
  await act(async () => { await Promise.resolve(); });

  fireEvent.click(screen.getByTestId('toggle-official-token-active'));
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-save-official-token'));
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(mocks.updateToken).toHaveBeenCalledWith(
    { data: { html: '<p>Saved token draft</p>', isActive: true, expectedVersion: 4 } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/admin/official-information'] });
  expect(mocks.invalidate).toHaveBeenCalledWith({ queryKey: ['/api/site/official-information'] });
  expect(screen.getByTestId('status-admin-official-information-success')).toHaveTextContent('Token information saved and published.');
});

test('Admin can remove a saved information section and its public visibility', async () => {
  const confirm = vi.fn(() => true);
  vi.stubGlobal('confirm', confirm);
  render(<OfficialInformationAdmin />);
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(screen.getByTestId('button-delete-official-token'));

  expect(confirm).toHaveBeenCalled();
  expect(mocks.updateToken).toHaveBeenCalledWith(
    { data: { html: '', isActive: false, expectedVersion: 4 } },
    expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
  );
  expect(await screen.findByTestId('status-admin-official-information-success')).toHaveTextContent('Token information removed.');
});

test('Admin shows an API error and copies its details', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  mocks.updateToken.mockImplementation((_variables, options) => options?.onError?.({
    data: { error: { code: 'OFFICIAL_INFORMATION_VERSION_CONFLICT', message: 'Refresh and review the current draft.' } },
  }));
  render(<OfficialInformationAdmin />);
  await act(async () => { await Promise.resolve(); });
  fireEvent.click(screen.getByTestId('button-save-official-token'));

  expect(await screen.findByTestId('status-admin-official-information-error')).toHaveTextContent('Refresh and review the current draft.');
  await act(async () => {
    fireEvent.click(screen.getByTestId('button-copy-admin-official-info-error'));
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('OFFICIAL_INFORMATION_VERSION_CONFLICT'));
  expect(screen.getByTestId('button-copy-admin-official-info-error')).toHaveTextContent('Copied');
});

test('Roadmap upload sends the PDF to private storage then asks the API to verify and attach it', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetch);
  render(<OfficialInformationAdmin />);
  await act(async () => { await Promise.resolve(); });
  fireEvent.change(screen.getByTestId('input-official-roadmap-title'), { target: { value: 'Airdrop Launchpad roadmap' } });
  const file = new File(['%PDF-1.7\n%%EOF'], 'roadmap.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByTestId('input-official-roadmap-pdf'), { target: { files: [file] } });

  await waitFor(() => expect(mocks.completeUpload).toHaveBeenCalled());
  expect(mocks.createUpload).toHaveBeenCalledWith({
    data: { fileName: 'roadmap.pdf', contentType: 'application/pdf', size: file.size },
  });
  expect(fetch).toHaveBeenCalledWith('https://storage.example.invalid/signed-upload', {
    method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file,
  });
  expect(mocks.completeUpload).toHaveBeenCalledWith({
    uploadId: '92d46ac3-e423-43e0-91ee-4b76f18b412a',
    data: { title: 'Airdrop Launchpad roadmap', expectedVersion: 4 },
  });
  expect(await screen.findByTestId('status-admin-official-information-success')).toHaveTextContent('Roadmap PDF uploaded and attached');
});

test('Public page only renders published sections and exposes both roadmap actions', () => {
  mocks.publicQuery.mockReturnValue({
    data: {
      roadmap: { title: 'Official roadmap', fileName: 'roadmap.pdf', documentUrl: '/api/official-information/roadmap.pdf' },
      tokenDetails: null,
      airdropDetails: { html: '<h2>Airdrop</h2><p>Published airdrop information.</p>' },
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  });
  render(<OfficialInformationPage />);
  expect(screen.getByTestId('section-public-official-airdrop')).toHaveTextContent('Published airdrop information.');
  expect(screen.queryByTestId('section-public-official-token')).not.toBeInTheDocument();
  expect(screen.getByTestId('link-public-roadmap-pdf')).toHaveAttribute('href', '/api/official-information/roadmap.pdf');
  expect(screen.getByTestId('link-download-public-roadmap-pdf')).toHaveAttribute('href', '/api/official-information/roadmap.pdf?download=true');
});
