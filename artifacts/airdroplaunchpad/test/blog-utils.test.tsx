import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { blogExtensions } from '@/components/blog/editor-extensions';
import { checkImageDimensions, checkImageFile, classifySaveError, draftToInput, emptyDraft, normalizeLink, parseTags, slugify, toEmbedUrl, validateDraft } from '@/components/blog/blog-utils';

describe('blog utils', () => {
  it('slugifies', () => { expect(slugify('  Ünïcode Airdrop -- Guide! ')).toBe('unicode-airdrop-guide'); });
  it('drafts need only title/slug/author; publishing needs everything', () => {
    const d = { ...emptyDraft('Mara'), title: 'Hi', slug: 'hi' };
    expect(validateDraft(d, { bannerConfirmed: false })).toEqual({});
    const errs = validateDraft({ ...d, status: 'published' }, { bannerConfirmed: false });
    expect(Object.keys(errs).sort()).toEqual(['banner', 'categoryId', 'content', 'excerpt']);
  });
  it('rejects past schedule', () => {
    const errs = validateDraft({ ...emptyDraft('M'), title: 'a', slug: 'a', status: 'scheduled', scheduledLocal: '2020-01-01T10:00' }, { bannerConfirmed: true });
    expect(errs.scheduledAt).toMatch(/future/);
  });
  it('sends expectedVersion and clears schedule for non-scheduled', () => {
    const input = draftToInput({ ...emptyDraft('M'), scheduledLocal: '2030-01-01T10:00' }, 4);
    expect(input.expectedVersion).toBe(4);
    expect(input.scheduledAt).toBeNull();
  });
  it('classifies 409s', () => {
    expect(classifySaveError({ status: 409, data: { error: { code: 'slug_taken', message: 'slug' } } })).toBe('slug');
    expect(classifySaveError({ status: 409, data: { error: { code: 'version_conflict', message: 'stale' } } })).toBe('conflict');
  });
  it('validates files, dimensions, links, embeds, tags', () => {
    expect(checkImageFile({ type: 'image/gif', size: 10, name: 'a.gif' }).ok).toBe(false);
    expect(checkImageFile({ type: 'image/png', size: 6 * 1024 * 1024, name: 'a.png' }).ok).toBe(false);
    expect(checkImageDimensions(1600, 900, 'banner').warning).toMatch(/cropped/);
    expect(checkImageDimensions(1200, 600, 'banner').warning).toBeUndefined();
    expect(normalizeLink('javascript:alert(1)')).toBeNull();
    expect(normalizeLink('example.com')).toBe('https://example.com/');
    expect(toEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(toEmbedUrl('https://vimeo.com/123456789')).toBe('https://player.vimeo.com/video/123456789');
    expect(toEmbedUrl('https://evil.test/embed/x')).toBeNull();
    expect(parseTags('a, B ,a', ['b'])).toEqual(['b', 'a']);
  });
});

describe('editor HTML', () => {
  it('keeps figures/videos from allowed sources and drops others', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const editor = new Editor({ extensions: blogExtensions, content: `<figure><img src="/api/blog/media/${id}" alt="x"><figcaption>Cap</figcaption></figure><img src="https://evil.test/a.png"><div class="video-embed"><iframe src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"></iframe></div><iframe src="https://evil.test/x"></iframe>` });
    const html = editor.getHTML();
    expect(html).toContain(`<figure><img src="/api/blog/media/${id}"`);
    expect(html).toContain('<figcaption>Cap</figcaption>');
    expect(html).toContain('class="video-embed"');
    expect(html).not.toContain('evil.test');
    editor.destroy();
  });
});
