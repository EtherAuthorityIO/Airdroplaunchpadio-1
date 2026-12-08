import { getGetAdminCampaignReportQueryKey, useGetAdminCampaignReport } from '@workspace/api-client-react';
import { Download } from 'lucide-react';
import { AdminGuidance } from '@/components/admin-guidance';

const box = 'rounded-2xl border border-card-border bg-card shadow-sm';
const fmt = (value: number) => new Intl.NumberFormat().format(value);
const date = (value?: string | null) => value
  ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : '—';
const label = (value: string) => value.replaceAll('_', ' ');

function downloadCsv(name: string, headers: string[], rows: (string | number | null)[][]) {
  const escape = (value: string | number | null) => {
    const raw = String(value ?? '');
    const safe = typeof value === 'string' && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const content = [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AdminCampaignReport() {
  const report = useGetAdminCampaignReport({
    query: { queryKey: getGetAdminCampaignReportQueryKey() },
  });

  return (
    <section className={box} data-testid="section-admin-campaign-report">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 p-5 sm:px-6">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[.15em] text-primary">Campaign performance</p>
          <h2 className="font-display mt-1 text-xl font-bold">Campaign Performance Report</h2>
          <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted-foreground">
            Null chain values mean not configured or unknown. Status fields are reported as supplied; they are not independently verified on-chain.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => report.data && downloadCsv(
              'airdrop-launchpad-campaign-report.csv',
              ['Campaign ID', 'Project', 'Campaign', 'Approval', 'Status', 'Network', 'Token', 'Participants', 'Task completions', 'Claim attempts', 'Verified claims', 'Task rewards allocated', 'Referral accrued', 'Referral undistributed', 'Deposited tokens', 'Allocated tokens', 'Distributed tokens', 'Reserved tokens', 'Remaining tokens', 'Balance status', 'Gas funding status', 'Last checked'],
              report.data.items.map((row) => [
                row.campaignId, row.projectName, row.campaignName, row.approvalStatus, row.campaignStatus,
                row.network, row.tokenSymbol, row.participants, row.taskCompletions, row.claimAttempts,
                row.verifiedClaims, row.taskRewardsAllocated, row.referralRewardsAccrued,
                row.referralRewardsUndistributed, row.totalDepositedTokens, row.totalAllocatedTokens,
                row.totalDistributedTokens, row.reservedTokens, row.remainingTokens, row.balanceStatus,
                row.gasFundingStatus, row.lastCheckedAt,
              ]),
            )}
            disabled={!report.data || report.isLoading}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-50"
            data-testid="button-export-campaign-report"
          >
            <Download className="h-3.5 w-3.5" />
            Export campaign rows
          </button>
          <span className="font-mono text-[9px] text-muted-foreground">
            {report.data ? `${report.data.items.length} rows · generated ${date(report.data.generatedAt)}` : '—'}
          </span>
        </div>
      </div>

      <div className="px-5 pt-4 sm:px-6">
        <AdminGuidance
          purpose="Compare campaign participation, task, claim, reward, balance, and gas-funding records."
          scope="Read-only report data supplied by the Admin reporting service; null funding values remain unknown."
          confirm="Export campaign rows downloads the loaded dataset as CSV; use Retry if the report fails to load."
        />
      </div>

      {report.isLoading ? (
        <div role="status" className="space-y-2 p-5">
          <div className="skeleton h-12 rounded-lg" />
          <div className="skeleton h-12 rounded-lg" />
        </div>
      ) : report.isError ? (
        <div role="alert" className="p-5 text-sm text-destructive">
          Campaign report could not load.{' '}
          <button type="button" onClick={() => report.refetch()} className="underline">Retry</button>
        </div>
      ) : !report.data?.items.length ? (
        <p className="p-5 text-sm text-muted-foreground">No campaign report rows are available.</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-b-xl">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="bg-muted/60 font-mono text-[9px] uppercase text-muted-foreground">
                <tr>
                  {['Project / campaign', 'Approval · status', 'Network', 'People', 'Completions', 'Claims', 'Rewards allocated', 'Referral accrued', 'Balance status', 'Gas', 'Last checked'].map((cell) => (
                    <th key={cell} className="px-3 py-3 font-medium">{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {report.data.items.map((item) => (
                  <tr key={item.campaignId} className="align-top">
                    <td className="px-3 py-3">
                      <p className="font-semibold">{item.projectName}</p>
                      <p className="mt-1 text-muted-foreground">{item.campaignName} · {item.tokenSymbol}</p>
                    </td>
                    <td className="px-3 py-3">{label(item.approvalStatus)}<p className="mt-1 text-muted-foreground">{label(item.campaignStatus)}</p></td>
                    <td className="px-3 py-3">{item.network}</td>
                    <td className="px-3 py-3 font-mono">{fmt(item.participants)}</td>
                    <td className="px-3 py-3 font-mono">{fmt(item.taskCompletions)}</td>
                    <td className="px-3 py-3 font-mono">{fmt(item.claimAttempts)} / {fmt(item.verifiedClaims)} verified</td>
                    <td className="px-3 py-3 font-mono">{item.taskRewardsAllocated}</td>
                    <td className="px-3 py-3 font-mono">{item.referralRewardsAccrued}<p className="mt-1 text-muted-foreground">Undistributed {item.referralRewardsUndistributed}</p></td>
                    <td className="px-3 py-3">{label(item.balanceStatus)}{item.totalDepositedTokens === null && <p className="mt-1 text-[9px] text-muted-foreground">Deposit unknown</p>}</td>
                    <td className="px-3 py-3">{label(item.gasFundingStatus)}</td>
                    <td className="px-3 py-3 text-muted-foreground">{date(item.lastCheckedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="border-t border-border/70 p-5 sm:px-6">
            <summary className="cursor-pointer text-xs font-semibold">Campaign funding and balance details</summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {report.data.items.map((item) => (
                <article key={item.campaignId} className="rounded-xl border border-border/70 bg-background/60 p-3">
                  <p className="truncate text-xs font-semibold">{item.projectName} / {item.campaignName}</p>
                  <p className="mt-1 font-mono text-[9px] text-muted-foreground">{item.tokenSymbol} · {label(item.balanceStatus)} · gas {label(item.gasFundingStatus)}</p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
                    <dt className="text-muted-foreground">Deposited</dt><dd className="text-right font-mono">{item.totalDepositedTokens ?? '—'}</dd>
                    <dt className="text-muted-foreground">Allocated</dt><dd className="text-right font-mono">{item.totalAllocatedTokens ?? '—'}</dd>
                    <dt className="text-muted-foreground">Distributed</dt><dd className="text-right font-mono">{item.totalDistributedTokens ?? '—'}</dd>
                    <dt className="text-muted-foreground">Reserved</dt><dd className="text-right font-mono">{item.reservedTokens ?? '—'}</dd>
                    <dt className="text-muted-foreground">Remaining</dt><dd className="text-right font-mono">{item.remainingTokens ?? '—'}</dd>
                  </dl>
                </article>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
