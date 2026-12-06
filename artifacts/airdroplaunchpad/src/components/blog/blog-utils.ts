import type { BlogMedia, BlogPostDetail, BlogPostInput, BlogPostInputStatus } from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_MEGAPIXELS = 40_000_000;
export const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type AllowedImageType = typeof ALLOWED_IMAGE_TYPES[number];

export const STATUS_LABEL: Record<BlogPostInputStatus, string> = {
  draft: 'Draft', scheduled: 'Scheduled', published: 'Published', unpublished: 'Unpublished',
};

/** Local editable shape. Mirrors BlogPostInput with UI-friendly fields. */
export interface BlogDraft {
  title: string;
  slug: string;
  slugTouched: boolean;
  excerpt: string;
  authorName: string;
  contentHtml: string;
  status: BlogPostInputStatus;
  isActive: boolean;
  isFeatured: boolean;
  displayOrder: string;
  categoryId: string;
  bannerMediaId: string | null;
  tags: string[];
  scheduledLocal: string;
  bannerTitle: string;
  bannerSubtitle: string;
  bannerAlign: 'left' | 'center' | 'right';
  bannerPosition: 'top' | 'center' | 'bottom';
  bannerImagePosition: 'top' | 'center' | 'bottom' | 'left' | 'right';
  bannerTextColor: string;
  bannerOverlayColor: string;
  bannerOverlayOpacity: number;
  seoTitle: string;
  metaDescription: string;
  focusKeywords: string;
  socialMediaId: string | null;
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
}

export const emptyDraft = (authorName = ''): BlogDraft => ({
  title: '', slug: '', slugTouched: false, excerpt: '', authorName, contentHtml: '', status: 'draft', isActive: true, isFeatured: false,
  displayOrder: '0', categoryId: '', bannerMediaId: null, tags: [], scheduledLocal: '', bannerTitle: '', bannerSubtitle: '',
  bannerAlign: 'left', bannerPosition: 'bottom', bannerImagePosition: 'center', bannerTextColor: '#ffffff', bannerOverlayColor: '#0c1f22',
  bannerOverlayOpacity: 0.45, seoTitle: '', metaDescription: '', focusKeywords: '', socialMediaId: null, canonicalUrl: '', ogTitle: '', ogDescription: '',
});

const oneOf = <T extends string>(value: string, allowed: readonly T[], fallback: T): T => (allowed as readonly string[]).includes(value) ? value as T : fallback;

export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 180).replace(/-+$/, '');
}

/** ISO → value for <input type="datetime-local"> in the browser's timezone. */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** <input type="datetime-local"> value (local wall time) → UTC ISO string. */
export function localInputToIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
export function timezoneLabel(date = new Date()): string {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time';
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '−';
  const abs = Math.abs(offset);
  return `${zone} (UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')})`;
}

export function draftFromPost(post: BlogPostDetail): BlogDraft {
  return {
    title: post.title, slug: post.slug, slugTouched: true, excerpt: post.excerpt, authorName: post.authorName, contentHtml: post.contentHtml,
    status: post.status, isActive: post.isActive, isFeatured: post.isFeatured, displayOrder: String(post.displayOrder), categoryId: post.categoryId ?? '',
    bannerMediaId: post.banner?.id ?? null, tags: [...post.tags], scheduledLocal: isoToLocalInput(post.scheduledAt),
    bannerTitle: post.bannerTitle ?? '', bannerSubtitle: post.bannerSubtitle ?? '',
    bannerAlign: oneOf(post.bannerAlign, ['left', 'center', 'right'], 'left'),
    bannerPosition: oneOf(post.bannerPosition, ['top', 'center', 'bottom'], 'bottom'),
    bannerImagePosition: oneOf(post.bannerImagePosition, ['top', 'center', 'bottom', 'left', 'right'], 'center'),
    bannerTextColor: HEX_PATTERN.test(post.bannerTextColor) ? post.bannerTextColor : '#ffffff',
    bannerOverlayColor: HEX_PATTERN.test(post.bannerOverlayColor) ? post.bannerOverlayColor : '#0c1f22',
    bannerOverlayOpacity: clampOpacity(post.bannerOverlayOpacity),
    seoTitle: post.seoTitle ?? '', metaDescription: post.metaDescription ?? '', focusKeywords: post.focusKeywords ?? '',
    socialMediaId: post.socialMediaId ?? null, canonicalUrl: post.canonicalUrl ?? '', ogTitle: post.ogTitle ?? '', ogDescription: post.ogDescription ?? '',
  };
}

export function clampOpacity(value: number): number {
  return Number.isFinite(value) ? Math.min(0.9, Math.max(0, Math.round(value * 100) / 100)) : 0.45;
}

export function draftToInput(draft: BlogDraft, expectedVersion?: number): BlogPostInput {
  const order = Number.parseInt(draft.displayOrder, 10);
  return {
    title: draft.title.trim(), slug: draft.slug.trim(), excerpt: draft.excerpt.trim(), authorName: draft.authorName.trim(),
    contentHtml: draft.contentHtml, status: draft.status, isActive: draft.isActive, isFeatured: draft.isFeatured,
    displayOrder: Number.isFinite(order) ? Math.min(1_000_000, Math.max(0, order)) : 0,
    categoryId: draft.categoryId || null, bannerMediaId: draft.bannerMediaId, tags: draft.tags,
    scheduledAt: draft.status === 'scheduled' ? localInputToIso(draft.scheduledLocal) : null,
    ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    bannerTitle: draft.bannerTitle.trim(), bannerSubtitle: draft.bannerSubtitle.trim(), bannerAlign: draft.bannerAlign,
    bannerPosition: draft.bannerPosition, bannerImagePosition: draft.bannerImagePosition,
    bannerTextColor: HEX_PATTERN.test(draft.bannerTextColor) ? draft.bannerTextColor : '#ffffff',
    bannerOverlayColor: HEX_PATTERN.test(draft.bannerOverlayColor) ? draft.bannerOverlayColor : '#0c1f22',
    bannerOverlayOpacity: clampOpacity(draft.bannerOverlayOpacity),
    seoTitle: draft.seoTitle.trim(), metaDescription: draft.metaDescription.trim(), focusKeywords: draft.focusKeywords.trim(),
    socialMediaId: draft.socialMediaId, canonicalUrl: draft.canonicalUrl.trim() || null, ogTitle: draft.ogTitle.trim(), ogDescription: draft.ogDescription.trim(),
  };
}

/** Comparable snapshot used to detect unsaved edits. */
export const draftSignature = (draft: BlogDraft) => JSON.stringify({ ...draft, slugTouched: undefined });

export function htmlHasContent(html: string): boolean {
  if (/<(img|iframe)\b/i.test(html)) return true;
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0;
}

export type FieldErrors = Partial<Record<'title' | 'slug' | 'authorName' | 'excerpt' | 'categoryId' | 'banner' | 'content' | 'scheduledAt' | 'canonicalUrl' | 'tags' | 'displayOrder', string>>;

export interface ValidationContext { bannerConfirmed: boolean; now?: Date }

/** Mirrors the backend contract. Drafts may be incomplete; publish/schedule may not. */
export function validateDraft(draft: BlogDraft, ctx: ValidationContext): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.title.trim()) errors.title = 'Add a title — even drafts need one.';
  else if (draft.title.trim().length > 220) errors.title = 'Titles are limited to 220 characters.';
  if (!draft.slug.trim()) errors.slug = 'Add a URL slug.';
  else if (!SLUG_PATTERN.test(draft.slug.trim())) errors.slug = 'Use lowercase letters, numbers and single hyphens only (e.g. airdrop-safety-checklist).';
  if (!draft.authorName.trim()) errors.authorName = 'Add the author name shown on the article.';
  if (draft.excerpt.length > 500) errors.excerpt = 'Excerpts are limited to 500 characters.';
  const order = Number(draft.displayOrder);
  if (!Number.isInteger(order) || order < 0 || order > 1_000_000) errors.displayOrder = 'Use a whole number from 0 to 1,000,000.';
  if (draft.tags.length > 20) errors.tags = 'Up to 20 tags.';
  if (draft.canonicalUrl.trim()) {
    try {
      const url = new URL(draft.canonicalUrl.trim());
      if (url.protocol !== 'https:' && url.protocol !== 'http:') errors.canonicalUrl = 'Canonical URL must start with https://';
    } catch { errors.canonicalUrl = 'Enter a complete URL, e.g. https://example.com/article'; }
  }
  if (draft.status === 'published' || draft.status === 'scheduled') {
    if (!draft.excerpt.trim()) errors.excerpt = 'Publishing needs a short excerpt for cards and search results.';
    if (!draft.categoryId) errors.categoryId = 'Choose a category before publishing.';
    if (!draft.bannerMediaId || !ctx.bannerConfirmed) errors.banner = 'Upload a banner image before publishing.';
    if (!htmlHasContent(draft.contentHtml)) errors.content = 'Write the article before publishing.';
  }
  if (draft.status === 'scheduled') {
    const iso = localInputToIso(draft.scheduledLocal);
    if (!iso) errors.scheduledAt = 'Pick the date and time to publish.';
    else if (new Date(iso).getTime() <= (ctx.now ?? new Date()).getTime()) errors.scheduledAt = 'Scheduled time must be in the future.';
  }
  return errors;
}

/* ------------------------------------------------------------- media */
export interface ImageCheck { ok: boolean; error?: string; warning?: string }

export function checkImageFile(file: { type: string; size: number; name: string }): ImageCheck {
  if (!(ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type)) return { ok: false, error: `${file.name || 'This file'} is ${file.type || 'an unknown type'}. Use WebP, PNG or JPG.` };
  if (file.size <= 0) return { ok: false, error: 'The file is empty.' };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: `The file is ${formatBytes(file.size)}. The limit is 5 MB — export a smaller WebP or JPG.` };
  return { ok: true };
}

export function checkImageDimensions(width: number, height: number, kind: 'banner' | 'inline' | 'social'): ImageCheck {
  if (!width || !height) return { ok: false, error: 'The image dimensions could not be read.' };
  if (width * height > MAX_MEGAPIXELS) return { ok: false, error: `${width}×${height} is over 40 megapixels. Resize it before uploading.` };
  if (kind === 'banner') {
    const ratio = width / height;
    if (Math.abs(ratio - 2) > 0.04) return { ok: true, warning: `This image is ${width}×${height} (${ratio.toFixed(2)}:1). Banners display at 2:1, so part of it will be cropped — use the focal point control to choose what stays visible.` };
    if (width < 1200) return { ok: true, warning: `This image is ${width}×${height}. It fits 2:1 but is smaller than 1200×600 and may look soft on large screens.` };
  }
  if (kind === 'social' && (width < 1200 || height < 600)) return { ok: true, warning: `Social previews look best at 1200×630 or larger; this image is ${width}×${height}.` };
  return { ok: true };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** Only media served by the blog media endpoint may be inserted into articles. */
export function isBlogMediaUrl(url: string): boolean {
  return /^\/api\/blog\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url);
}

/* ------------------------------------------------------------- embeds */
/** Returns the canonical HTTPS embed URL for supported YouTube/Vimeo links, else null. */
export function toEmbedUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.replace(/^www\.|^m\./, '');
  const yt = (id: string | null | undefined) => id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  if (host === 'youtu.be') return yt(url.pathname.slice(1).split('/')[0]);
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') return yt(url.searchParams.get('v'));
    const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
    return yt(m?.[1]);
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = url.pathname.match(/^\/(?:video\/)?(\d{5,12})(?:\/|$)/);
    return m ? `https://player.vimeo.com/video/${m[1]}` : null;
  }
  return null;
}
export function isAllowedEmbedSrc(src: string): boolean {
  return /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[A-Za-z0-9_-]{11}$/.test(src) || /^https:\/\/player\.vimeo\.com\/video\/\d{5,12}$/.test(src);
}

/** Hyperlinks must use a safe protocol. Bare domains become https. */
export function normalizeLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(v)) return v;
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch { return null; }
}

export function parseTags(value: string, existing: string[]): string[] {
  const next = [...existing];
  for (const raw of value.split(',')) {
    const tag = raw.trim().replace(/\s+/g, ' ').slice(0, 50);
    if (tag && !next.some((t) => t.toLowerCase() === tag.toLowerCase())) next.push(tag);
  }
  return next.slice(0, 20);
}

/* ------------------------------------------------------------- errors */
export function errorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}
export function errorCode(error: unknown): string {
  const data = (error as { data?: { error?: { code?: unknown } } } | null)?.data;
  return typeof data?.error?.code === 'string' ? data.error.code : '';
}
export type SaveFailure = 'slug' | 'conflict' | 'validation' | 'other';
export function classifySaveError(error: unknown): SaveFailure {
  const status = errorStatus(error);
  const text = `${errorCode(error)} ${safeErrorDetails(error)}`.toLowerCase();
  if (status === 409) return /slug/.test(text) ? 'slug' : 'conflict';
  if (status === 400 || status === 422) return 'validation';
  return 'other';
}
export { safeErrorDetails };

export const mediaLabel = (m: BlogMedia) => `${m.name} · ${m.width}×${m.height} · ${formatBytes(m.size)}`;

export const fmtDateTime = (value?: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
export const fmtNumber = (value: number) => new Intl.NumberFormat().format(value);
