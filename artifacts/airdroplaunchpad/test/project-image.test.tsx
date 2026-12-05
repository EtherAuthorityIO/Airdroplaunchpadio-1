import { afterEach, describe, expect, it, vi } from 'vitest';
import { resizeProjectImage } from '../src/lib/project-image';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('project image preparation', () => {
  it('keeps appropriately sized images unchanged and releases the decoded bitmap', async () => {
    const file = new File(['image'], 'logo.png', { type: 'image/png' });
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 800, height: 800, close }));

    await expect(resizeProjectImage(file, 'logo')).resolves.toBe(file);
    expect(close).toHaveBeenCalledOnce();
  });

  it('resizes large banners without changing their aspect ratio or format', async () => {
    const file = new File(['image'], 'banner.webp', { type: 'image/webp', lastModified: 123 });
    const close = vi.fn();
    const drawImage = vi.fn();
    const context = { drawImage } as unknown as CanvasRenderingContext2D;
    const canvas = document.createElement('canvas');
    Object.defineProperty(canvas, 'getContext', { value: vi.fn(() => context) });
    Object.defineProperty(canvas, 'toBlob', {
      value: vi.fn((callback: BlobCallback, type?: string) => callback(new Blob(['resized'], { type }))),
    });
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4800, height: 2400, close }));

    const resized = await resizeProjectImage(file, 'banner');

    expect(canvas.width).toBe(2400);
    expect(canvas.height).toBe(1200);
    expect(drawImage).toHaveBeenCalledOnce();
    expect(resized.name).toBe('banner.webp');
    expect(resized.type).toBe('image/webp');
    expect(close).toHaveBeenCalledOnce();
  });

  it('returns a clear error when image decoding is unavailable', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    const file = new File(['image'], 'logo.png', { type: 'image/png' });
    await expect(resizeProjectImage(file, 'logo')).rejects.toThrow(/cannot prepare image previews/i);
  });
});
