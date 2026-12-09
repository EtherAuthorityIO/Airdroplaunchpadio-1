import { useMemo, useState } from 'react';
import { ArrowUpRight, AtSign, Camera, Globe2, Link2, MessageCircle, Newspaper, Play, Send, Users, Video } from 'lucide-react';
import { SiDiscord, SiFacebook, SiInstagram, SiMedium, SiTelegram, SiYoutube, SiX } from 'react-icons/si';
import { FaLinkedinIn } from 'react-icons/fa6';
import type { IconType } from 'react-icons';
import { getGetPublicOfficialSocialAccountsQueryKey, useGetPublicOfficialSocialAccounts } from '@workspace/api-client-react';
import type { OfficialSocialAccount } from '@workspace/api-client-react';

const platformIcons: Record<string, IconType> = {
  telegram: SiTelegram, x: SiX, discord: SiDiscord, instagram: SiInstagram,
  facebook: SiFacebook, youtube: SiYoutube, medium: SiMedium, linkedin: FaLinkedinIn,
};
const catalogIcons = {
  globe: Globe2, link: Link2, 'message-circle': MessageCircle, send: Send,
  'at-sign': AtSign, camera: Camera, video: Video, play: Play, users: Users, newspaper: Newspaper,
};

function AccountMark({ account }: { account: OfficialSocialAccount }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (account.iconUrl && !imageFailed) {
    return <img src={account.iconUrl} alt="" loading="lazy" decoding="async" onError={() => setImageFailed(true)} className="h-6 w-6 rounded-md object-cover" />;
  }
  const key = account.iconKey?.toLowerCase() ?? account.platform.toLowerCase();
  const PlatformIcon = platformIcons[key];
  const CatalogIcon = catalogIcons[key as keyof typeof catalogIcons] ?? Globe2;
  return PlatformIcon
    ? <PlatformIcon aria-hidden="true" className="h-5 w-5" />
    : <CatalogIcon aria-hidden="true" className="h-5 w-5" />;
}

export function PublicOfficialAccounts({ safetyWarning = false, compact = false }: { safetyWarning?: boolean; compact?: boolean }) {
  const query = useGetPublicOfficialSocialAccounts({
    query: { queryKey: getGetPublicOfficialSocialAccountsQueryKey(), staleTime: 60_000, refetchInterval: 60_000, refetchOnWindowFocus: true },
  });
  const accounts = useMemo(() => [...(query.data?.items ?? [])].filter((item) => item.active), [query.data?.items])
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const accountList = query.isLoading ? <div role="status" aria-label="Loading official accounts" className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
    {[1, 2, 3].map((item) => <div key={item} className={`skeleton rounded-xl ${compact ? 'h-12' : 'h-[76px]'}`} />)}
  </div> : query.isError ? <div role="alert" className="rounded-xl border border-destructive/20 bg-destructive/[.04] p-3 text-xs text-destructive" data-testid="status-official-accounts-error">
    Official accounts could not be loaded. <button type="button" onClick={() => query.refetch()} className="ml-1 font-bold underline underline-offset-4" data-testid="button-retry-official-accounts">Try again</button>
  </div> : accounts.length === 0 ? <div className="rounded-xl border border-dashed border-border px-3 py-5 text-center" data-testid="empty-official-accounts">
    <p className="text-xs font-semibold">No official accounts are published right now.</p><p className="mt-1 text-[10px] leading-4 text-muted-foreground">Check back here before following a new channel.</p>
  </div> : <ul className={`grid gap-2 ${compact ? '' : 'sm:grid-cols-2 lg:grid-cols-3'}`} data-testid="list-official-accounts">
    {accounts.map((account) => <li key={account.id}>
      <a href={account.url} target="_blank" rel="noopener noreferrer" aria-label={`Open official ${account.platform} account: ${account.accountName} (opens in a new tab)`} title={`${account.platform}: ${account.accountName}`} data-testid={`link-official-account-${account.id}`} className={`group flex items-center gap-2.5 rounded-xl border border-border/80 bg-background/65 px-3 py-2.5 transition-colors hover:border-primary/35 hover:bg-primary/[.035] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? 'min-h-12' : 'min-h-[76px] gap-3 px-4 py-3'}`}>
        <span className={`grid shrink-0 place-items-center rounded-lg border border-primary/10 bg-primary/[.07] text-primary ${compact ? 'h-8 w-8' : 'h-11 w-11 rounded-xl'}`}><AccountMark account={account} /></span>
        <span className="min-w-0 flex-1"><span className="block text-[9px] font-semibold uppercase tracking-[.1em] text-muted-foreground">{account.platform}</span><span className="mt-0.5 block truncate text-xs font-bold text-foreground">{account.accountName}</span></span>
        <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
      </a>
    </li>)}
  </ul>;

  if (compact) {
    return <section aria-labelledby="official-accounts-title" className="space-y-3" data-testid="section-official-social-accounts">
      <div>
        <h2 id="official-accounts-title" className="font-mono text-[10px] font-bold uppercase tracking-[.15em] text-foreground">Official Social Channels</h2>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">Use team-managed accounts and verify links through this website.</p>
      </div>
      {safetyWarning && <p role="note" className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-950" data-testid="notice-official-account-safety">Beware of fake accounts impersonating Airdrop Launchpad. We cannot guarantee the authenticity of accounts or messages outside our officially published channels. Always verify links through our official website.</p>}
      {accountList}
    </section>;
  }

  return <section aria-labelledby="official-accounts-title" className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16" data-testid="section-official-social-accounts">
    <div className="overflow-hidden rounded-[1.5rem] border border-card-border bg-card shadow-sm">
      <div className="grid gap-5 border-b border-border/70 bg-primary/[.035] p-6 sm:grid-cols-[1fr_auto] sm:items-center sm:px-8">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[.18em] text-primary">Verified channels</p>
          <h2 id="official-accounts-title" className="font-display mt-2 text-2xl font-bold sm:text-3xl">Only Trust Our Official Accounts</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Use these team-managed links to reach Airdrop Launchpad. Treat unexpected messages and lookalike profiles with caution.</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-primary/15 bg-card px-3 py-2 font-mono text-[10px] text-primary"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />Official links only</span>
      </div>
      <div className="p-5 sm:p-7">
        {safetyWarning && <p role="note" className="mb-4 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950" data-testid="notice-official-account-safety">Beware of fake accounts impersonating Airdrop Launchpad. We cannot guarantee the authenticity of accounts or messages outside our officially published channels. Always verify links through our official website.</p>}
        {accountList}
      </div>
    </div>
  </section>;
}

export default PublicOfficialAccounts;
