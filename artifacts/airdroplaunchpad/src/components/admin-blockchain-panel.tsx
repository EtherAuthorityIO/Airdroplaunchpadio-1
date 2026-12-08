import { useGetBlockchainNetworks } from '@workspace/api-client-react';
import { Layers3, RefreshCw, ShieldAlert } from 'lucide-react';
import { AdminGuidance } from '@/components/admin-guidance';

const familyLabel: Record<string, string> = {
  evm: 'EVM-compatible',
  solana: 'Solana',
  tron: 'TRON',
  hyperliquid: 'Hyperliquid-specific',
  bitcoin_utxo: 'Bitcoin / UTXO',
  stellar: 'Stellar',
  near: 'NEAR',
};

export default function AdminBlockchainPanel() {
  const networks = useGetBlockchainNetworks();

  return (
    <section className="mt-8 overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-blockchain">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Layers3 className="h-5 w-5" aria-hidden="true" /></span>
          <div><p className="font-mono text-[10px] uppercase tracking-[.15em] text-primary">Blockchain configuration</p><h2 className="mt-1 text-lg font-bold">Supported network catalog</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">The catalog prepares network and address-family routing. RPC providers and deployed contracts have not been supplied, so balance checks and transactions remain disabled.</p></div>
        </div>
        <button type="button" onClick={() => networks.refetch()} disabled={networks.isFetching} data-testid="button-refresh-blockchain-networks" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-secondary disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${networks.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button>
      </header>
      <div className="px-5 pt-4 sm:px-6">
        <AdminGuidance
          purpose="Inspect supported network names, address families, and the configuration state exposed to campaign forms."
          scope="This catalog is read-only here; RPC providers and deployed contracts are not configured by these records."
          confirm="Use Refresh to reload the catalog. No network changes are saved from this screen."
        />
      </div>
      {networks.isPending ? <div role="status" aria-label="Loading supported networks" className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 6 }, (_, index) => <div key={index} className="skeleton h-24 rounded-xl" />)}</div>
        : networks.isError ? <div className="p-6 text-sm text-destructive" role="alert" data-testid="error-blockchain-networks"><p>Blockchain network configuration could not load.</p><button type="button" onClick={() => networks.refetch()} className="mt-2 font-semibold underline">Retry</button></div>
          : <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3" data-testid="list-blockchain-networks">
            {networks.data.items.map((network) => <article key={network.id} className="rounded-xl border border-border/80 bg-background/70 p-4" data-testid={`blockchain-network-${network.id}`}>
              <div className="flex items-start justify-between gap-2"><h3 className="text-sm font-bold">{network.name}</h3><span className="rounded-full bg-amber-50 px-2 py-1 font-mono text-[9px] uppercase text-amber-900">Configuration required</span></div>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[11px]">
                <dt className="text-muted-foreground">Adapter family</dt><dd className="text-right font-medium">{familyLabel[network.family] ?? network.family}</dd>
                <dt className="text-muted-foreground">Chain ID</dt><dd className="text-right font-mono">{network.chainId ?? 'Not provided'}</dd>
                <dt className="text-muted-foreground">Address format</dt><dd className="text-right font-mono">{network.addressFormat.replaceAll('_', ' ')}</dd>
              </dl>
            </article>)}
          </div>}
      <footer className="flex items-start gap-2 border-t border-border/70 bg-muted/25 px-5 py-4 text-[11px] leading-5 text-muted-foreground sm:px-6">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <p>Campaign contract addresses are stored on each campaign after deployment. No address, RPC endpoint, signing key, balance, or transaction result is fabricated by this catalog.</p>
      </footer>
    </section>
  );
}
