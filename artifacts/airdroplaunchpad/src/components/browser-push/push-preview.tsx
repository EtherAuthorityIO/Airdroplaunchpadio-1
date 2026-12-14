import { useState } from 'react';
import { Bell, Monitor, Smartphone } from 'lucide-react';

export default function PushPreview({
  title,
  message,
  destinationUrl,
  categoryName,
  mediaKind,
  mediaUrl,
}: {
  title: string;
  message: string;
  destinationUrl: string;
  categoryName?: string | null;
  mediaKind: 'image' | 'icon';
  mediaUrl: string | null;
}) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  return <div className="space-y-3" data-testid="push-preview">
    <div role="radiogroup" aria-label="Preview device" className="inline-flex rounded-lg border border-border bg-card p-0.5">
      <button type="button" role="radio" aria-checked={device === 'desktop'} onClick={() => setDevice('desktop')} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${device === 'desktop' ? 'bg-[#17302f] text-[#eef3e4]' : 'text-muted-foreground hover:bg-secondary'}`} data-testid="button-preview-desktop">
        <Monitor className="h-3 w-3" />Desktop
      </button>
      <button type="button" role="radio" aria-checked={device === 'mobile'} onClick={() => setDevice('mobile')} className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-bold transition-colors ${device === 'mobile' ? 'bg-[#17302f] text-[#eef3e4]' : 'text-muted-foreground hover:bg-secondary'}`} data-testid="button-preview-mobile">
        <Smartphone className="h-3 w-3" />Mobile
      </button>
    </div>
    <div className={`overflow-hidden border border-border bg-card shadow-[0_18px_40px_-28px_rgba(23,48,47,.6)] transition-all ${device === 'mobile' ? 'mx-auto max-w-[270px] rounded-2xl' : 'rounded-xl'}`}>
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><Bell className="h-3 w-3" />Airdrop Launchpad · now</span>
        {categoryName && <span className="rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[8px] font-semibold uppercase text-primary">{categoryName}</span>}
      </div>
      <div className="flex gap-3 p-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#17302f] text-[#ced14e]">
          {mediaKind === 'icon' && mediaUrl ? <img src={mediaUrl} alt="Notification icon preview" className="h-full w-full object-cover" /> : <span className="font-display text-sm font-bold">AL</span>}
        </div>
        <div className="min-w-0">
          <p className="line-clamp-2 text-sm font-bold leading-5">{title || <span className="text-muted-foreground">Notification title</span>}</p>
          <p className="mt-0.5 line-clamp-4 whitespace-pre-line text-xs leading-5 text-muted-foreground">{message || 'Message text appears here.'}</p>
          {destinationUrl && <p className="mt-1 truncate font-mono text-[9px] text-primary">{destinationUrl}</p>}
        </div>
      </div>
      {mediaKind === 'image' && mediaUrl && <img src={mediaUrl} alt="Notification image preview" className="aspect-[2/1] w-full object-cover" />}
    </div>
  </div>;
}
