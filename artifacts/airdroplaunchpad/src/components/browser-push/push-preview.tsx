import { Bell } from 'lucide-react';

export default function PushPreview({ title, message, destinationUrl, mediaKind, mediaUrl }: { title: string; message: string; destinationUrl: string; mediaKind: 'image' | 'icon'; mediaUrl: string | null }) {
  return <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_18px_40px_-28px_rgba(23,48,47,.6)]" data-testid="push-preview">
    <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2 text-[10px] text-muted-foreground"><Bell className="h-3 w-3" />Airdrop Launchpad · now</div>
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
  </div>;
}
