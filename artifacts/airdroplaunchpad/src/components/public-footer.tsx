import { ArrowUpRight, Bell, Mail, MessageCircle, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { getGetPublicFooterSettingsQueryKey, useGetPublicFooterSettings } from '@workspace/api-client-react';
import { SiTelegram } from 'react-icons/si';
import QueryErrorNotice from '@/components/query-error-notice';
import { BrandLogo } from '@/components/brand-mark';
import { NewsletterSignup } from '@/components/newsletter-signup';
import { PublicOfficialAccounts } from '@/components/official-social-accounts';

const exploreLinks = [
  { label: 'Home', href: '/' },
  { label: 'E-Voting Airdrops', href: '/#e-voting-airdrops' },
  { label: 'Upcoming Airdrops', href: '/discover#discovery-published-projects-status-upcoming' },
  { label: 'Running Airdrops', href: '/discover#discovery-published-projects-status-running' },
  { label: 'Inactive Airdrops', href: '/discover#discovery-published-projects-status-inactive' },
  { label: 'Completed Airdrops', href: '/discover#discovery-published-projects-status-completed' },
  { label: 'Airdrop Calendar', href: '/calendar' },
  { label: 'Community updates', href: '/community' },
  { label: 'FAQ', href: '/#faq' },
  { label: 'Airdrop Alert', href: '#browser-alerts' },
];

export default function PublicFooter() {
  const footerRef = useRef<HTMLElement | null>(null);
  const [nearFooter, setNearFooter] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = footerRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setNearFooter(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearFooter(true);
        observer.disconnect();
      }
    }, { rootMargin: '240px 0px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const settings = useGetPublicFooterSettings({ query: { queryKey: getGetPublicFooterSettingsQueryKey(), enabled: nearFooter, staleTime: 30_000, refetchInterval: nearFooter ? 60_000 : false, refetchOnWindowFocus: true } });
  const platformLinks = <>
    <Link href="/about" data-testid="link-footer-about" className="font-semibold text-foreground hover:text-primary">About Airdrop Launchpad</Link>
    <Link href="/official-info" data-testid="link-footer-official-info" className="font-semibold text-foreground hover:text-primary">Official information</Link>
    <Link href="/panel/project_desk" data-testid="link-footer-project-owner" className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline">Project Owner / Get Listed<ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link>
    <Link href="/stay-safe" data-testid="link-footer-stay-safe" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />Stay Safe Guide</Link>
    <Link href="/support?mode=chat" data-testid="link-footer-live-chat" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />Live chat</Link>
    <Link href="/support?mode=query" data-testid="link-footer-query" className="font-semibold text-foreground hover:text-primary">Submit a query</Link>
    <a href={settings.data?.supportEmail ? `mailto:${settings.data.supportEmail}` : '/support?mode=query'} data-testid="link-footer-contact" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><Mail className="h-3.5 w-3.5" />Contact Us</a>
    {settings.data?.telegramSupportUrl && <a data-testid="link-footer-telegram-support" href={settings.data.telegramSupportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary">Telegram support<ArrowUpRight className="h-3 w-3" /></a>}
    {settings.data?.telegramChannelUrl && <a data-testid="link-footer-telegram-channel" href={settings.data.telegramChannelUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Channel<ArrowUpRight className="h-3 w-3" /></a>}
    {settings.data?.telegramGroupUrl && <a data-testid="link-footer-telegram-group" href={settings.data.telegramGroupUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-primary"><SiTelegram aria-hidden="true" className="h-3.5 w-3.5" />Telegram Group<ArrowUpRight className="h-3 w-3" /></a>}
  </>;

  return <footer ref={footerRef} className="relative mx-auto flex max-w-7xl flex-col gap-7 border-t border-border px-5 py-8 text-[11px] text-muted-foreground sm:px-8 sm:py-10">
    <div className="grid gap-8 sm:grid-cols-2 xl:grid-cols-[1.1fr_.9fr_1fr_1fr]" data-testid="footer-sections">
      <section className="space-y-3">
        <Link href="/" aria-label="Airdrop Launchpad home" className="inline-block w-fit py-2"><BrandLogo /></Link>
        <p className="text-xs font-semibold leading-5 text-foreground">By the crypto community, for the crypto community.</p>
        <p className="max-w-xs text-xs leading-5">{settings.data?.footerText ?? 'Discover projects and follow campaign updates in one place.'}</p>
      </section>
      <nav aria-label="Explore" className="space-y-3">
        <h2 className="font-mono text-[10px] font-bold uppercase tracking-[.16em] text-foreground">Explore</h2>
        <ul className="space-y-2.5">{exploreLinks.map(({ label, href }) => <li key={label}>{label === 'Airdrop Alert'
          ? <button type="button" onClick={() => window.dispatchEvent(new Event('airdrop-launchpad:open-browser-alerts'))} className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition hover:text-primary" data-testid="button-footer-browser-alerts"><Bell className="h-3.5 w-3.5 text-primary" />Airdrop Alert</button>
          : <Link href={href} data-testid={`link-footer-explore-${label.toLowerCase().replaceAll(' ', '-')}`} className="font-medium text-muted-foreground transition hover:text-primary">{label}</Link>}</li>)}</ul>
      </nav>
      <nav aria-label="Platform" className="space-y-3">
        <h2 className="font-mono text-[10px] font-bold uppercase tracking-[.16em] text-foreground">Platform</h2>
        <div className="flex flex-col items-start gap-3">{platformLinks}</div>
      </nav>
      {nearFooter && <PublicOfficialAccounts compact />}
    </div>
    <div aria-label="Newsletter subscription" className="border-y border-border/70 py-6">
      <NewsletterSignup />
    </div>
    {settings.isLoading && <div role="status" aria-label="Loading footer settings" className="skeleton h-8 w-full rounded-lg" />}
    {settings.isError && <QueryErrorNotice title="Some footer links could not load." error={settings.error} onRetry={() => settings.refetch()} />}
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-border/70 pt-4">
        <p className="leading-5">Campaign details are displayed as configured and reviewed; funding status is not a guarantee of future availability.</p>
      </div>
      <p className="border-t border-border/60 pt-4 text-[10px] text-muted-foreground" data-testid="footer-copyright">© {new Date().getFullYear()} Airdrop Launchpad. All rights reserved.</p>
    </div>
  </footer>;
}
