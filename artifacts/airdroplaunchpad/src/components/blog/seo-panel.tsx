import { useRef } from 'react';
import { ImageUp, RefreshCw } from 'lucide-react';
import type { BlogMedia } from '@workspace/api-client-react';
import { checkImageDimensions, mediaLabel, type BlogDraft, type FieldErrors } from './blog-utils';
import { Callout } from './feedback';
import { PHASE_LABEL, type UploadState } from './use-blog-media-upload';

function Counter({ value, max, ideal }: { value: string; max: number; ideal?: [number, number] }) {
  const n = value.length;
  const tone = n > max ? 'text-destructive' : ideal && n >= ideal[0] && n <= ideal[1] ? 'text-primary' : 'text-muted-foreground';
  return <span className={`font-mono text-[10px] ${tone}`}>{n}/{ideal ? `${ideal[0]}–${ideal[1]} ideal` : max}</span>;
}

export default function SeoPanel({ draft, set, errors, media, onUpload, uploadState, busy }: {
  draft: BlogDraft; set: (patch: Partial<BlogDraft>) => void; errors: FieldErrors; media: BlogMedia[]; onUpload: (file: File) => void; uploadState: UploadState; busy: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const social = media.find((m) => m.id === draft.socialMediaId) ?? null;
  const banner = media.find((m) => m.id === draft.bannerMediaId) ?? null;
  const shownImage = social ?? banner;
  const title = draft.seoTitle || (draft.title ? `${draft.title} · Airdrop Launchpad` : 'Article title · Airdrop Launchpad');
  const description = draft.metaDescription || draft.excerpt || 'The excerpt is used when no meta description is set.';
  const origin = typeof window !== 'undefined' ? window.location.host : 'airdroplaunchpad';
  const warn = social ? checkImageDimensions(social.width, social.height, 'social').warning : undefined;

  return <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,.9fr)]">
    <div className="space-y-4">
      <label className="block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">SEO title<Counter value={draft.seoTitle} max={220} ideal={[30, 60]} /></span><input value={draft.seoTitle} maxLength={220} onChange={(e) => set({ seoTitle: e.target.value })} placeholder={title} className="blog-input mt-1" data-testid="input-seo-title" /></label>
      <label className="block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">Meta description<Counter value={draft.metaDescription} max={500} ideal={[120, 160]} /></span><textarea rows={3} value={draft.metaDescription} maxLength={500} onChange={(e) => set({ metaDescription: e.target.value })} placeholder="Defaults to the excerpt" className="blog-input mt-1" data-testid="input-meta-description" /></label>
      <label className="block text-[11px] font-semibold text-muted-foreground">Focus keywords <span className="font-normal">(comma separated)</span><input value={draft.focusKeywords} maxLength={500} onChange={(e) => set({ focusKeywords: e.target.value })} placeholder="airdrop safety, testnet guide" className="blog-input mt-1" data-testid="input-focus-keywords" /></label>
      <label className="block text-[11px] font-semibold text-muted-foreground">Canonical URL <span className="font-normal">(only if this article first appeared elsewhere)</span><input type="url" value={draft.canonicalUrl} maxLength={2048} onChange={(e) => set({ canonicalUrl: e.target.value })} placeholder={`https://${origin}/blog/${draft.slug || 'your-slug'}`} aria-invalid={Boolean(errors.canonicalUrl)} className="blog-input mt-1" data-testid="input-canonical-url" />{errors.canonicalUrl && <span role="alert" className="mt-1 block text-destructive">{errors.canonicalUrl}</span>}</label>
      <div className="border-t border-border/70 pt-4">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Open Graph (social sharing)</p>
        <label className="mt-2 block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">OG title<Counter value={draft.ogTitle} max={220} /></span><input value={draft.ogTitle} maxLength={220} onChange={(e) => set({ ogTitle: e.target.value })} placeholder="Defaults to SEO title" className="blog-input mt-1" data-testid="input-og-title" /></label>
        <label className="mt-3 block text-[11px] font-semibold text-muted-foreground"><span className="flex justify-between">OG description<Counter value={draft.ogDescription} max={500} /></span><textarea rows={2} value={draft.ogDescription} maxLength={500} onChange={(e) => set({ ogDescription: e.target.value })} placeholder="Defaults to meta description" className="blog-input mt-1" data-testid="input-og-description" /></label>
        <div className="mt-3">
          <p className="text-[11px] font-semibold text-muted-foreground">Social sharing image</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <select value={draft.socialMediaId ?? ''} onChange={(e) => set({ socialMediaId: e.target.value || null })} className="blog-input max-w-xs flex-1" aria-label="Social sharing image" data-testid="select-social-image">
              <option value="">Use the banner image</option>
              {media.map((m) => <option key={m.id} value={m.id}>{mediaLabel(m)}</option>)}
            </select>
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="blog-btn" data-testid="button-upload-social">{busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />}{busy ? PHASE_LABEL[uploadState.phase] : 'Upload new'}</button>
            <input ref={fileRef} type="file" accept="image/webp,image/png,image/jpeg" className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} data-testid="input-social-file" />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">Recommended 1200×630 · WebP, PNG or JPG · ≤ 5 MB.</p>
          {uploadState.phase !== 'idle' && <div className="mt-2"><Callout tone={uploadState.phase === 'error' ? 'error' : uploadState.phase === 'done' ? 'success' : 'pending'} title={uploadState.message || PHASE_LABEL[uploadState.phase]} details={uploadState.details || undefined} testId="status-social-upload" /></div>}
          {warn && <div className="mt-2"><Callout tone="warning" title="Social image size">{warn}</Callout></div>}
        </div>
      </div>
    </div>

    <div className="space-y-4">
      <div>
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">Search result preview</p>
        <div className="mt-2 rounded-xl border border-border bg-card p-4" data-testid="preview-serp">
          <p className="truncate text-[11px] text-muted-foreground">{origin} › blog › {draft.slug || 'your-slug'}</p>
          <p className="mt-1 line-clamp-1 text-base font-semibold text-[#1d5c8f]">{title}</p>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{description}</p>
        </div>
      </div>
      <div>
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">Share card preview</p>
        <div className="mt-2 overflow-hidden rounded-xl border border-border bg-card" data-testid="preview-share-card">
          <div className="aspect-[1.91/1] bg-gradient-to-br from-[#17302f] to-[#0c1f22]">{shownImage && <img src={shownImage.url} alt="" className="h-full w-full object-cover" />}</div>
          <div className="border-t border-border p-3"><p className="text-[10px] uppercase text-muted-foreground">{origin}</p><p className="mt-0.5 line-clamp-1 text-sm font-semibold">{draft.ogTitle || title}</p><p className="line-clamp-2 text-[11px] text-muted-foreground">{draft.ogDescription || description}</p></div>
        </div>
      </div>
    </div>
  </div>;
}
