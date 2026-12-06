import { ArrowUpRight, Mail, MessageCircle, ShieldCheck } from 'lucide-react';
import { Link } from 'wouter';
import { getGetPublicFooterSettingsQueryKey, useGetPublicFooterSettings } from '@workspace/api-client-react';
import { SiTelegram } from 'react-icons/si';
import QueryErrorNotice from '@/components/query-error-notice';
import { BrandLogo } from '@/components/brand-mark';
import { PublicOfficialAccounts } from '@/components/official-social-accounts';

export default function PublicFooter() {
  const settings = useGetPublicFooterSettings({ query: { queryKey: getGetPublicFooterSettingsQueryKey(), refetchInterval: 15000, refetchOnWindowFocus: true } });
  return <footer className="relative mx-auto flex max-w-7xl flex-col gap-5 border-t border-border px-5 py-7 text-[11px] text-muted-foreground sm:px-8">
    <Link href="/" aria-label="Airdrop Launchpad home" className="w-fit py-3"><BrandLogo /></Link>
    {settings.isLoading ? <div role="status" aria-label="Loading footer settings" className="skeleton h-8 w-full rounded-lg" /> : settings.isError ? <div className="space-y-3"><QueryErrorNotice title="Footer settings could not load." error={settings.error} onRetry={() => settings.refetch()} /><div className="flex flex-wrap gap-4"><Link href="/calendar" className="font-semibold text-primary underline-offset-4 hover:underline">Airdrop Calendar</Link><Link href="/stay-safe" className="font-semibold text-primary underline-offset-4 hover:underline">Stay Safe</Link><Link href="/support?mode=chat" className="font-semibold text-primary underline-offset-4 hover:underline">Live chat</Link><Link href="/support?mode=query" className="font-semibold text-primary underline-offset-4 hover:underline">Submit a query</Link></div></div> : settings.data && <>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="max-w-xl"><p className="leading-5">{settings.data.footerText}</p><p className="mt-2 text-[10px]">Campaign details are displayed as configured and reviewed; funding status is not a guarantee of future availability.</p></div>
        <nav aria-label="Footer links" className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <Link href="/calendar" data-testid="link-footer-calendar" className="font-semibold text-primary underline-offset-4 hover:underline">Airdrop Calendar</Link>
          <Link href="/stay-safe" data-testid="link-footer-stay-safe" className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"><ShieldCheck className="h-3.5 w-3.5" />Stay Safe</Link>
          <Link href="/support?mode=chat" data-testid="link-footer-live-chat" className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline"><MessageCircle className="h-3.5 w-3.5" />Live chat</Link>
          <Link href="/support?mode=query" data-testid="link-footer-query" className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-4 hover:underline">Submit a query</Link>
          {settings.data.supportEmail && <a data-testid="link-footer-support-email" href={`mailto:${settings.data.supportEmail}`} className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><Mail className="h-3.5 w-3.5" />{settings.data.supportEmail}</a>}
          {settings.data.telegramSupportUrl && <a data-testid="link-footer-telegram-support" href={settings.data.telegramSupportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary">Telegram support<ArrowUpRight className="h-3 w-3" /></a>}
           {settings.data.telegramChannelUrl && <a data-testid="link-footer-telegram-channel" href={settings.data.telegramChannelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Channel<ArrowUpRight className="h-3 w-3" /></a>}
           {settings.data.telegramGroupUrl && <a data-testid="link-footer-telegram-group" href={settings.data.telegramGroupUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Group<ArrowUpRight className="h-3 w-3" /></a>}
        </nav>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4 font-mono text-[9px] uppercase tracking-wide"><span>Airdrop Launchpad · International campaigns</span><span>Footer settings served from validated public configuration</span></div>
    </>}
    <PublicOfficialAccounts />
  </footer>;
}
