import { useState } from 'react';
import { getGetPublicFooterSettingsQueryKey, useGetPublicFooterSettings } from '@workspace/api-client-react';
import { ArrowUpRight } from 'lucide-react';
import { SiTelegram } from 'react-icons/si';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type TelegramOption = { key: 'channel' | 'group'; label: string; url: string };

/** Only absolute https URLs configured by an Admin are ever offered. Nothing is invented. */
export function safeTelegramUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? value.trim() : null;
  } catch {
    return null;
  }
}

export function telegramOptionsFrom(settings: { telegramChannelUrl?: string | null; telegramGroupUrl?: string | null } | undefined): TelegramOption[] {
  const channel = safeTelegramUrl(settings?.telegramChannelUrl);
  const group = safeTelegramUrl(settings?.telegramGroupUrl);
  return [
    ...(channel ? [{ key: 'channel' as const, label: 'Telegram Channel', url: channel }] : []),
    ...(group ? [{ key: 'group' as const, label: 'Telegram Group', url: group }] : []),
  ];
}

export function useTelegramOptions() {
  const footer = useGetPublicFooterSettings({
    query: {
      queryKey: getGetPublicFooterSettingsQueryKey(),
      staleTime: 30_000,
      refetchInterval: 60_000,
      refetchOnWindowFocus: true,
      meta: { suppressGlobalError: true },
    },
  });
  return { options: telegramOptionsFrom(footer.data), isError: footer.isError, isLoading: footer.isLoading };
}

type Props = {
  /** icon: square header button. button: labelled CTA button. */
  variant?: 'icon' | 'button';
  /** test id scope, e.g. "header" -> button-header-telegram */
  scope?: string;
  tone?: 'light' | 'dark';
  className?: string;
};

export default function TelegramLinks({ variant = 'icon', scope = 'header', tone = 'light', className = '' }: Props) {
  const [open, setOpen] = useState(false);
  const { options, isError, isLoading } = useTelegramOptions();
  const reason = isError ? 'Telegram links could not load' : isLoading ? 'Loading Telegram links' : 'Telegram links are not configured';
  const iconBase = tone === 'dark'
    ? 'border-white/15 bg-white/5 text-[#f1f4e4] hover:bg-white/10'
    : 'border-border bg-card text-foreground hover:bg-secondary';

  if (!options.length) {
    if (variant === 'icon') {
      return <button type="button" disabled aria-label={isError ? 'Telegram links unavailable' : 'Telegram links are not configured'} title={reason} className={`grid h-10 w-10 cursor-not-allowed place-items-center rounded-lg border opacity-60 ${iconBase} ${className}`} data-testid={`button-${scope}-telegram-disabled`}>
        <SiTelegram aria-hidden="true" className="h-5 w-5" />
      </button>;
    }
    return <div className={`inline-flex flex-col gap-1 ${className}`}>
      <button type="button" disabled aria-describedby={`${scope}-telegram-reason`} className={`inline-flex min-h-11 cursor-not-allowed items-center gap-2 rounded-xl border px-5 text-sm font-bold opacity-60 ${iconBase}`} data-testid={`button-${scope}-telegram-disabled`}>
        <SiTelegram aria-hidden="true" className="h-4 w-4" />Join Telegram
      </button>
      <span id={`${scope}-telegram-reason`} className={`text-[11px] ${tone === 'dark' ? 'text-[#a9c4c0]' : 'text-muted-foreground'}`} data-testid={`text-${scope}-telegram-reason`}>{reason}.</span>
    </div>;
  }

  const trigger = variant === 'icon'
    ? <button type="button" aria-label="Open Telegram links" title="Telegram links" className={`relative grid h-10 w-10 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${iconBase} ${className}`} data-testid={`button-${scope}-telegram`}>
      <SiTelegram aria-hidden="true" className="h-5 w-5" />
    </button>
    : <button type="button" className={`tg-cta group inline-flex min-h-11 items-center gap-2 rounded-xl border px-5 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${iconBase} ${className}`} data-testid={`button-${scope}-telegram`}>
      <SiTelegram aria-hidden="true" className="h-4 w-4 transition-transform group-hover:-rotate-12" />Join Telegram
    </button>;

  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent align="end" className="w-60 p-2" data-testid={`menu-${scope}-telegram`}>
      <p className="px-2 py-1.5 font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">Join the community</p>
      {options.map((option) => <a key={option.key} href={option.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="flex min-h-10 items-center gap-2 rounded-md px-2 text-sm font-semibold hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid={`link-${scope}-telegram-${option.key}`}>
        <SiTelegram aria-hidden="true" className="h-4 w-4 text-primary" />{option.label}<ArrowUpRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
      </a>)}
    </PopoverContent>
  </Popover>;
}
