import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import BannerPanel from '../src/components/blog/banner-panel';
import { emptyDraft } from '../src/components/blog/blog-utils';
import { useBlogMediaUpload } from '../src/components/blog/use-blog-media-upload';

const api = vi.hoisted(() => ({ request: vi.fn(), confirm: vi.fn() }));
vi.mock('@workspace/api-client-react', () => ({
  useRequestAdminBlogMediaUpload: () => ({ mutateAsync: api.request }),
  useConfirmAdminBlogMedia: () => ({ mutateAsync: api.confirm }),
}));
const media = { id: 'media-id', url: '/api/blog/media/media-id', name: 'banner.webp', width: 1200, height: 600, size: 123, contentType: 'image/webp' };
beforeEach(() => {
  api.request.mockReset().mockResolvedValue({ mediaId: media.id, uploadURL: 'https://storage.example.invalid/upload' });
  api.confirm.mockReset().mockResolvedValue(media);
  vi.stubGlobal('Image', class {
    naturalWidth = 1200; naturalHeight = 600; onload?: () => void;
    set src(_url: string) { queueMicrotask(() => this.onload?.()); }
  });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test-image'), revokeObjectURL: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

test.each(['banner', 'inline', 'social'] as const)('%s upload sends the selected bytes and confirms before success', async kind => {
  const file = new File([new Uint8Array([137, 80, 78, 71])], 'selected.png', { type: 'image/png' });
  const { result } = renderHook(() => useBlogMediaUpload(kind));
  let received: unknown;
  await act(async () => { received = await result.current.upload(file, async () => 'post-id'); });
  expect(api.request).toHaveBeenCalledWith({ postId: 'post-id', data: { name: file.name, contentType: file.type, size: file.size } });
  expect(fetch).toHaveBeenCalledWith('https://storage.example.invalid/upload', { method: 'PUT', body: file, headers: { 'Content-Type': 'image/png' } });
  expect(api.confirm).toHaveBeenCalledWith({ mediaId: media.id });
  expect(received).toEqual(media);
  expect(result.current.state.phase).toBe('done');
  expect(result.current.busy).toBe(false);
});
test('invalid files stop before reserving an upload', async () => {
  const { result } = renderHook(() => useBlogMediaUpload('banner'));
  await act(async () => { await result.current.upload(new File(['x'], 'bad.svg', { type: 'image/svg+xml' }), async () => 'post'); });
  expect(result.current.state.phase).toBe('error');
  expect(api.request).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
test('storage and confirmation errors remain readable and never report success', async () => {
  const { result } = renderHook(() => useBlogMediaUpload('banner'));
  const file = new File(['image'], 'image.png', { type: 'image/png' });
  vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 403, statusText: 'Forbidden' } as Response);
  await act(async () => { await result.current.upload(file, async () => 'post'); });
  expect(result.current.state.details).toContain('403 Forbidden');
  expect(api.confirm).not.toHaveBeenCalled();
  api.confirm.mockRejectedValueOnce(new Error('Actual verification failure'));
  await act(async () => { await result.current.upload(file, async () => 'post'); });
  expect(result.current.state.details).toContain('Actual verification failure');
  expect(result.current.state.phase).toBe('error');
});
test('the real banner file control forwards its File, resets selection and exposes replace/remove/focal controls', () => {
  const upload = vi.fn(), patch = vi.fn();
  render(<BannerPanel draft={emptyDraft()} set={patch} media={{ ...media, height: 252 }} onUpload={upload} busy={false}
    uploadState={{ phase: 'idle', message: '', details: '', warning: '', fileName: '' }} />);
  const file = new File(['image'], 'selected.png', { type: 'image/png' });
  const input = screen.getByTestId('input-banner-file');
  fireEvent.change(input, { target: { files: [file] } });
  expect(upload).toHaveBeenCalledWith(file);
  expect((input as HTMLInputElement).value).toBe('');
  expect(screen.getByRole('button', { name: 'Replace banner' })).toBeEnabled();
  expect(screen.getByTestId('warning-banner-dimensions')).toHaveTextContent('cropped');
  fireEvent.click(screen.getByTestId('segment-image-position-left'));
  expect(patch).toHaveBeenCalledWith({ bannerImagePosition: 'left' });
  fireEvent.click(screen.getByTestId('button-remove-banner'));
  expect(patch).toHaveBeenCalledWith({ bannerMediaId: null });
});
