import { ArrowUpRight, Mail, MessageCircle } from 'lucide-react';
import { Link } from 'wouter';
import { getGetPublicFooterSettingsQueryKey, useGetPublicFooterSettings } from '@workspace/api-client-react';
import { SiDiscord, SiFacebook, SiInstagram, SiMedium, SiTelegram, SiX, SiYoutube } from 'react-icons/si';
import { FaLinkedinIn } from 'react-icons/fa6';
import type { IconType } from 'react-icons';
import QueryErrorNotice from '@/components/query-error-notice';
import { BrandLogo } from '@/components/brand-mark';

const socialIcons: Record<string, IconType> = {
  telegram: SiTelegram,
  x: SiX,
  discord: SiDiscord,
  instagram: SiInstagram,
  facebook: SiFacebook,
  youtube: SiYoutube,
  medium: SiMedium,
  linkedin: FaLinkedinIn,
};
const readable = (value: string) => value === 'x' ? 'X' : value.charAt(0).toUpperCase() + value.slice(1);
export default function PublicFooter() {
  const settings = useGetPublicFooterSettings({ query: { queryKey: getGetPublicFooterSettingsQueryKey(), refetchInterval: 15000, refetchOnWindowFocus: true } });
  return <footer className="relative mx-auto flex max-w-7xl flex-col gap-5 border-t border-border px-5 py-7 text-[11px] text-muted-foreground sm:px-8">
    <Link href="/" aria-label="Airdrop Launchpad home" className="w-fit py-3"><BrandLogo /></Link>
    {settings.isLoading ? <div role="status" aria-label="Loading footer settings" className="skeleton h-8 w-full rounded-lg" /> : settings.isError ? <div className="space-y-3"><QueryErrorNotice title="Footer settings could not load." error={settings.error} onRetry={() => settings.refetch()} /><div className="flex flex-wrap gap-4"><Link href="/calendar" className="font-semibold text-primary underline-offset-4 hover:underline">Airdrop Calendar</Link><Link href="/support?mode=chat" className="font-semibold text-primary underline-offset-4 hover:underline">Live chat</Link><Link href="/support?mode=query" className="font-semibold text-primary underline-offset-4 hover:underline">Submit a query</Link></div></div> : settings.data && <>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="max-w-xl"><p className="leading-5">{settings.data.footerText}</p><p className="mt-2 text-[10px]">Campaign details are displayed as configured and reviewed; funding status is not a guarantee of future availability.</p></div>
        <nav aria-label="Footer links" className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link href="/calendar" data-testid="link-footer-calendar" className="font-semibold text-primary underline-offset-4 hover:underline">Airdrop Calendar</Link>
          <Link href="/support?mode=chat" data-testid="link-footer-live-chat" className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"><MessageCircle className="h-3.5 w-3.5" />Live chat</Link>
          <Link href="/support?mode=query" data-testid="link-footer-query" className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline">Submit a query</Link>
          {settings.data.supportEmail && <a data-testid="link-footer-support-email" href={`mailto:${settings.data.supportEmail}`} className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><Mail className="h-3.5 w-3.5" />{settings.data.supportEmail}</a>}
          {settings.data.telegramSupportUrl && <a data-testid="link-footer-telegram-support" href={settings.data.telegramSupportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary">Telegram support<ArrowUpRight className="h-3 w-3" /></a>}
           {settings.data.telegramChannelUrl && <a data-testid="link-footer-telegram-channel" href={settings.data.telegramChannelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Channel<ArrowUpRight className="h-3 w-3" /></a>}
           {settings.data.telegramGroupUrl && <a data-testid="link-footer-telegram-group" href={settings.data.telegramGroupUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Group<ArrowUpRight className="h-3 w-3" /></a>}
          {settings.data.socialLinks.map(({ platform, url }) => {
            const Icon = socialIcons[platform];
            if (!Icon) return null;
            return <a key={`${platform}-${url}`} data-testid={`link-footer-social-${platform}`} href={url} target="_blank" rel="noopener noreferrer" aria-label={readable(platform)} title={readable(platform)} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border/80 text-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Icon aria-hidden="true" className="h-4 w-4" /></a>;
          })}
        </nav>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 font-mono text-[9px] uppercase tracking-wide"><span>Airdrop Launchpad · International campaigns</span><span>Footer settings served from validated public configuration</span></div>
    </>}
  </footer>;
}
