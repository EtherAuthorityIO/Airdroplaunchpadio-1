import { useRef } from 'react';
import { ImageUp, RefreshCw, Trash2 } from 'lucide-react';
import type { BlogMedia } from '@workspace/api-client-react';
import { checkImageDimensions, formatBytes, type BlogDraft } from './blog-utils';
import { Callout } from './feedback';
import { PHASE_LABEL, type UploadState } from './use-blog-media-upload';

const POS: Record<BlogDraft['bannerImagePosition'], string> = { top: 'center top', center: 'center center', bottom: 'center bottom', left: 'left center', right: 'right center' };

function Segmented<T extends string>({ label, value, options, onChange, testId }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; testId: string }) {
  return <fieldset><legend className="text-[11px] font-semibold text-muted-foreground">{label}</legend>
    <div className="mt-1 inline-flex flex-wrap rounded-lg border border-border bg-muted/40 p-0.5">
      {options.map(([key, name]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${value === key ? 'bg-[#17302f] text-[#ced14e] shadow-sm' : 'text-muted-foreground hover:text-foreground'}`} data-testid={`${testId}-${key}`}>{name}</button>)}
    </div>
  </fieldset>;
}

function hexToRgba(hex: string, alpha: number) {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0x0c1f22;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function BannerPreview({ draft, media, compact = false }: { draft: BlogDraft; media: BlogMedia | null; compact?: boolean }) {
  const a = draft.bannerOverlayOpacity;
  const veil = a === 0 ? 'transparent' : draft.bannerPosition === 'center' ? hexToRgba(draft.bannerOverlayColor, a)
    : `linear-gradient(${draft.bannerPosition === 'top' ? '180deg' : '0deg'}, ${hexToRgba(draft.bannerOverlayColor, Math.min(.95, a + .25))} 0%, ${hexToRgba(draft.bannerOverlayColor, a)} 45%, ${hexToRgba(draft.bannerOverlayColor, a * .35)} 100%)`;
  const justify = draft.bannerPosition === 'top' ? 'justify-start' : draft.bannerPosition === 'center' ? 'justify-center' : 'justify-end';
  const items = draft.bannerAlign === 'center' ? 'items-center text-center' : draft.bannerAlign === 'right' ? 'items-end text-right' : 'items-start text-left';
  return <div className="relative aspect-[2/1] overflow-hidden rounded-xl bg-gradient-to-br from-[#17302f] to-[#0c1f22]" data-testid="preview-banner">
    {media && <img src={media.url} alt="" className="absolute inset-0 h-full w-full object-cover transition-[object-position] duration-500" style={{ objectPosition: POS[draft.bannerImagePosition] }} />}
    <div className="absolute inset-0" style={{ background: veil }} aria-hidden="true" />
    <div className={`relative flex h-full flex-col ${justify} ${items} ${compact ? 'p-3' : 'p-4 sm:p-6'}`} style={{ color: draft.bannerTextColor }}>
      <p className={`font-display font-bold leading-[1.05] ${compact ? 'text-base' : 'text-xl sm:text-3xl'}`}>{draft.bannerTitle || draft.title || 'Article title'}</p>
      {(draft.bannerSubtitle || draft.excerpt) && <p className={`mt-1.5 max-w-xl opacity-90 ${compact ? 'line-clamp-1 text-[10px]' : 'line-clamp-2 text-xs sm:text-sm'}`}>{draft.bannerSubtitle || draft.excerpt}</p>}
    </div>
    {!media && <span className="absolute right-3 top-3 rounded-full bg-white/10 px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-white/70">No banner yet</span>}
  </div>;
}

export default function BannerPanel({ draft, set, media, onUpload, uploadState, busy, error }: {
  draft: BlogDraft; set: (patch: Partial<BlogDraft>) => void; media: BlogMedia | null; onUpload: (file: File) => void; uploadState: UploadState; busy: boolean; error?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const dims = media ? checkImageDimensions(media.width, media.height, 'banner') : null;
  return <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)]">
    <div className="space-y-4">
      <BannerPreview draft={draft} media={media} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="blog-btn-primary" data-testid="button-upload-banner">{busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ImageUp className="h-4 w-4" />}{busy ? PHASE_LABEL[uploadState.phase] : media ? 'Replace banner' : 'Upload banner'}</button>
        {media && <button type="button" disabled={busy} onClick={() => set({ bannerMediaId: null })} className="blog-btn text-destructive" data-testid="button-remove-banner"><Trash2 className="h-4 w-4" />Remove</button>}
        <input ref={fileRef} type="file" accept="image/webp,image/png,image/jpeg" className="sr-only" tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ''; }} data-testid="input-banner-file" />
        {media && <span className="font-mono text-[10px] text-muted-foreground" data-testid="text-banner-meta">{media.width}×{media.height} · {formatBytes(media.size)}</span>}
      </div>
      {uploadState.phase !== 'idle' && <Callout tone={uploadState.phase === 'error' ? 'error' : uploadState.phase === 'done' ? 'success' : 'pending'} title={uploadState.message || PHASE_LABEL[uploadState.phase]} details={uploadState.details || undefined} testId="status-banner-upload" />}
      {dims?.warning && <Callout tone="warning" title="Check banner dimensions" testId="warning-banner-dimensions">{dims.warning}</Callout>}
      {error && <p role="alert" className="text-xs font-semibold text-destructive">{error}</p>}
      <Segmented label="Focal point (what stays visible when cropped — never stretched)" value={draft.bannerImagePosition} onChange={(v) => set({ bannerImagePosition: v })} testId="segment-image-position" options={[['top', 'Top'], ['center', 'Centre'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']]} />
    </div>

    <div className="space-y-4">
      <aside className="rounded-xl border border-dashed border-primary/30 bg-primary/[.04] p-3.5" aria-label="Recommended banner specification">
        <p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Recommended banner</p>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
          <dt className="text-muted-foreground">Width × height</dt><dd className="text-right font-mono font-semibold">1200 × 600 px</dd>
          <dt className="text-muted-foreground">Aspect ratio</dt><dd className="text-right font-mono font-semibold">2 : 1</dd>
          <dt className="text-muted-foreground">Format</dt><dd className="text-right font-mono font-semibold">WebP · PNG · JPG</dd>
          <dt className="text-muted-foreground">File size</dt><dd className="text-right font-mono font-semibold">≤ 5 MB (aim &lt; 400 KB)</dd>
          <dt className="text-muted-foreground">Maximum</dt><dd className="text-right font-mono font-semibold">40 megapixels</dd>
        </dl>
        <p className="mt-2 text-[10px] leading-4 text-muted-foreground">Keep important text away from the edges — mobile screens crop tighter.</p>
      </aside>
      <label className="block text-[11px] font-semibold text-muted-foreground">Banner title <span className="font-normal">(defaults to article title)</span><input value={draft.bannerTitle} maxLength={220} onChange={(e) => set({ bannerTitle: e.target.value })} className="blog-input mt-1" data-testid="input-banner-title" /></label>
      <label className="block text-[11px] font-semibold text-muted-foreground">Banner subtitle <span className="font-normal">(defaults to excerpt)</span><textarea value={draft.bannerSubtitle} maxLength={500} rows={2} onChange={(e) => set({ bannerSubtitle: e.target.value })} className="blog-input mt-1" data-testid="input-banner-subtitle" /></label>
      <div className="flex flex-wrap gap-4">
        <Segmented label="Text alignment" value={draft.bannerAlign} onChange={(v) => set({ bannerAlign: v })} testId="segment-banner-align" options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} />
        <Segmented label="Text position" value={draft.bannerPosition} onChange={(v) => set({ bannerPosition: v })} testId="segment-banner-position" options={[['top', 'Top'], ['center', 'Middle'], ['bottom', 'Bottom']]} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-[11px] font-semibold text-muted-foreground">Text colour<span className="mt-1 flex items-center gap-2"><input type="color" value={draft.bannerTextColor} onChange={(e) => set({ bannerTextColor: e.target.value })} className="h-10 w-11 cursor-pointer rounded-lg border border-border" data-testid="input-banner-text-color" /><code className="font-mono text-[11px]">{draft.bannerTextColor}</code></span></label>
        <label className="text-[11px] font-semibold text-muted-foreground">Overlay colour<span className="mt-1 flex items-center gap-2"><input type="color" value={draft.bannerOverlayColor} onChange={(e) => set({ bannerOverlayColor: e.target.value })} className="h-10 w-11 cursor-pointer rounded-lg border border-border" data-testid="input-banner-overlay-color" /><code className="font-mono text-[11px]">{draft.bannerOverlayColor}</code></span></label>
      </div>
      <label className="block text-[11px] font-semibold text-muted-foreground">Overlay strength <span className="font-mono">{Math.round(draft.bannerOverlayOpacity * 100)}%</span>
        <input type="range" min={0} max={0.9} step={0.05} value={draft.bannerOverlayOpacity} onChange={(e) => set({ bannerOverlayOpacity: Number(e.target.value) })} className="mt-2 w-full accent-[#367069]" data-testid="input-banner-overlay-opacity" />
      </label>
      <div className="flex flex-wrap gap-2">
        {([['Harbour', '#ffffff', '#0c1f22', .45], ['Signal', '#17302f', '#ced14e', .55], ['Clear', '#ffffff', '#000000', .2]] as const).map(([name, text, overlay, op]) => <button key={name} type="button" onClick={() => set({ bannerTextColor: text, bannerOverlayColor: overlay === '#000000' ? '#0c1f22' : overlay, bannerOverlayOpacity: op })} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[11px] font-semibold hover:border-primary/50"><span className="h-3 w-3 rounded-full" style={{ background: overlay }} />{name}</button>)}
      </div>
    </div>
  </div>;
}
