import {
  getGetBlockchainNetworksQueryKey,
  getListAccountWalletsQueryKey,
  useGetBlockchainNetworks,
  useListAccountWallets,
  useRequestWalletAddressChangeOtp,
  useSaveAccountWallet,
  useVerifyWalletAddressChangeOtp,
  type BlockchainNetwork,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Check, Copy, LoaderCircle, MailCheck, ShieldCheck, WalletCards } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import "@near-wallet-selector/modal-ui/styles.css";
import { connectInjectedWallet } from "@/lib/wallet-connectors";

type Notice = { kind: "success" | "error"; text: string };
type PendingChange = {
  networkId: string;
  address: string;
  expiresAt: string;
  resendAvailableAt: string;
};

function messageFrom(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    const record = error as {
      data?: { error?: { code?: unknown; message?: unknown; requestId?: unknown } };
      error?: { message?: unknown };
      message?: unknown;
    };
    const apiError = record.data?.error;
    if (typeof apiError?.message === "string" && apiError.message.trim()) {
      const details = [
        apiError.message,
        typeof apiError.code === "string" ? `Code: ${apiError.code}` : "",
        typeof apiError.requestId === "string" ? `Request ID: ${apiError.requestId}` : "",
      ].filter(Boolean);
      return details.join(" · ");
    }
    const candidate = record.error?.message ?? record.message;
    if (typeof candidate === "string" && candidate.trim()) return candidate;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The wallet action could not be completed. Try again.";
}

function networkMatch(network: BlockchainNetwork, value: string): boolean {
  const normalized = value.trim().toLocaleLowerCase().replaceAll("_", " ").replaceAll("-", " ");
  const aliases: Record<string, string> = {
    arbitrum: "arbitrum one",
    bsc: "bnb smart chain",
    "binance smart chain": "bnb smart chain",
    "hyperliquid l1": "hyperliquid",
    near: "near protocol",
    polygon: "polygon pos",
    "robinhood chain": "robinhood",
    "tron mainnet": "tron",
  };
  return network.id.toLocaleLowerCase().replaceAll("-", " ") === normalized
    || network.name.toLocaleLowerCase() === normalized
    || network.name.toLocaleLowerCase() === aliases[normalized];
}

function shortenAddress(address: string): string {
  if (address.length < 24) return address;
  return `${address.slice(0, 10)}…${address.slice(-8)}`;
}

function sameWalletAddress(network: BlockchainNetwork, left: string, right: string): boolean {
  return network.family === "evm" || (network.id === "bitcoin" && /^bc1/i.test(left) && /^bc1/i.test(right))
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

export default function WalletManagementPanel({
  initialNetworkName,
  compact = false,
}: {
  initialNetworkName?: string;
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const networks = useGetBlockchainNetworks({
    query: { queryKey: getGetBlockchainNetworksQueryKey() },
  });
  const wallets = useListAccountWallets({
    query: { queryKey: getListAccountWalletsQueryKey() },
  });
  const saveWallet = useSaveAccountWallet();
  const requestChangeOtp = useRequestWalletAddressChangeOtp();
  const verifyChangeOtp = useVerifyWalletAddressChangeOtp();
  const [selectedNetworkId, setSelectedNetworkId] = useState("");
  const [pendingChange, setPendingChange] = useState<PendingChange | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [copied, setCopied] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const isPending = connecting || saveWallet.isPending || requestChangeOtp.isPending || verifyChangeOtp.isPending;

  useEffect(() => {
    if (!networks.data?.items.length) return;
    if (initialNetworkName) {
      const preferred = networks.data.items.find((network) => networkMatch(network, initialNetworkName));
      setSelectedNetworkId(preferred?.id ?? "");
      return;
    }
    setSelectedNetworkId((current) => {
      if (current && networks.data?.items.some((network) => network.id === current)) return current;
      return networks.data!.items[0]?.id ?? "";
    });
  }, [initialNetworkName, networks.data]);

  useEffect(() => {
    if (!pendingChange) return;
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [pendingChange]);

  const walletByNetwork = useMemo(
    () => new Map((wallets.data?.items ?? []).map((wallet) => [wallet.networkId, wallet])),
    [wallets.data?.items],
  );
  const selectedNetwork = networks.data?.items.find((network) => network.id === selectedNetworkId);
  const selectedWallet = selectedNetwork ? walletByNetwork.get(selectedNetwork.id) : undefined;
  const pendingForSelectedNetwork = pendingChange?.networkId === selectedNetworkId ? pendingChange : null;
  const resendSeconds = pendingForSelectedNetwork
    ? Math.max(0, Math.ceil((new Date(pendingForSelectedNetwork.resendAvailableAt).getTime() - now) / 1000))
    : 0;
  const saveButtonLabel = selectedWallet ? "Connect a different wallet" : "Connect browser wallet";

  const reloadWallets = async () => {
    await queryClient.invalidateQueries({ queryKey: getListAccountWalletsQueryKey() });
  };

  const submitConnectedWallet = async (network: BlockchainNetwork, address: string) => {
    const existing = walletByNetwork.get(network.id);
    if (existing && !sameWalletAddress(network, existing.address, address)) {
      const result = await requestChangeOtp.mutateAsync({
        networkId: network.id,
        data: { address },
      });
      setPendingChange({
        networkId: network.id,
        address,
        expiresAt: result.expiresAt,
        resendAvailableAt: result.resendAvailableAt,
      });
      setOtpCode("");
      setNotice({ kind: "success", text: result.message });
      return;
    }

    const result = await saveWallet.mutateAsync({
      networkId: network.id,
      data: { address },
    });
    await reloadWallets();
    setPendingChange(null);
    setOtpCode("");
    setNotice({
      kind: "success",
      text: existing
        ? `${network.name} wallet is already saved to this account.`
        : `${network.name} wallet connected and saved to your account.`,
    });
    void result;
  };

  const connectSelectedWallet = async () => {
    if (!selectedNetwork) return;
    setNotice(null);
    setCopied(false);
    setConnecting(true);
    try {
      const address = await connectInjectedWallet(selectedNetwork);
      await submitConnectedWallet(selectedNetwork, address);
    } catch (error) {
      setNotice({ kind: "error", text: messageFrom(error) });
    } finally {
      setConnecting(false);
    }
  };

  const resendCode = async () => {
    if (!pendingForSelectedNetwork || resendSeconds > 0) return;
    const network = networks.data?.items.find((item) => item.id === pendingForSelectedNetwork.networkId);
    if (!network) {
      setNotice({ kind: "error", text: "The selected network is no longer available. Reload the page and try again." });
      return;
    }
    setNotice(null);
    try {
      const result = await requestChangeOtp.mutateAsync({
        networkId: network.id,
        data: { address: pendingForSelectedNetwork.address },
      });
      setPendingChange({
        ...pendingForSelectedNetwork,
        expiresAt: result.expiresAt,
        resendAvailableAt: result.resendAvailableAt,
      });
      setNotice({ kind: "success", text: result.message });
    } catch (error) {
      setNotice({ kind: "error", text: messageFrom(error) });
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!pendingForSelectedNetwork) return;
    setNotice(null);
    setCopied(false);
    try {
      await verifyChangeOtp.mutateAsync({
        networkId: pendingForSelectedNetwork.networkId,
        data: { code: otpCode },
      });
      await reloadWallets();
      const networkName = networks.data?.items.find((network) => network.id === pendingForSelectedNetwork.networkId)?.name ?? "Wallet";
      setPendingChange(null);
      setOtpCode("");
      setNotice({ kind: "success", text: `${networkName} wallet address changed after email verification.` });
    } catch (error) {
      setNotice({ kind: "error", text: messageFrom(error) });
    }
  };

  const copyError = async () => {
    if (notice?.kind !== "error") return;
    try {
      await navigator.clipboard.writeText(notice.text);
      setCopied(true);
    } catch {
      setNotice({ kind: "error", text: `${notice.text} (Copy failed; select this message to copy it.)` });
    }
  };

  if (networks.isLoading || wallets.isLoading) {
    return <section className={`rounded-2xl border border-card-border bg-card p-5 ${compact ? "" : "sm:p-6"}`} data-testid="panel-wallet-loading">
      <div role="status" className="inline-flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Loading supported networks and saved wallets…</div>
    </section>;
  }

  if (networks.isError || wallets.isError) {
    const errorText = networks.isError ? messageFrom(networks.error) : messageFrom(wallets.error);
    return <section role="alert" className="rounded-2xl border border-destructive/25 bg-card p-5" data-testid="panel-wallet-load-error">
      <div className="flex items-start gap-3"><AlertCircle className="mt-0.5 h-4 w-4 text-destructive" /><div><h3 className="text-sm font-semibold">Wallet settings could not load</h3><p className="mt-1 text-xs leading-5 text-destructive">{errorText}</p><button type="button" onClick={() => { void networks.refetch(); void wallets.refetch(); }} className="mt-3 rounded-lg border border-border px-3 py-2 text-xs font-semibold">Retry</button></div></div>
    </section>;
  }

  return <section className="overflow-hidden rounded-2xl border border-card-border bg-card" data-testid={compact ? "panel-wallet-campaign" : "panel-wallet-management"}>
    <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><WalletCards className="h-5 w-5" /></span>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">{compact ? "Campaign wallet" : "Wallet management"}</p>
          <h2 className="font-display mt-1 text-xl font-bold">{compact ? `Wallet for ${initialNetworkName ?? "this campaign"}` : "Your wallets"}</h2>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted-foreground">{compact ? "Connect the wallet for this campaign's network before a claim is available. Connecting does not submit a transaction." : "Save a separate browser wallet for each supported network. Changing a saved address requires a code sent to your verified email."}</p>
        </div>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[10px] font-semibold text-secondary-foreground"><ShieldCheck className="h-3.5 w-3.5" />No transaction requested</span>
    </header>

    <div className="space-y-5 p-5 sm:p-6">
      {!selectedNetwork
        ? <p role="alert" className="text-sm text-destructive">{initialNetworkName ? `Campaign network "${initialNetworkName}" is not in the supported wallet registry.` : "No supported blockchain networks are available."}</p>
        : <>
          {!compact && <div>
            <label htmlFor="wallet-network" className="mb-2 block text-xs font-semibold">Blockchain network</label>
            <select id="wallet-network" value={selectedNetwork.id} disabled={isPending} onChange={(event) => {
              setSelectedNetworkId(event.target.value);
              setNotice(null);
              setCopied(false);
            }} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" data-testid="select-wallet-network">
              {networks.data?.items.map((network) => <option key={network.id} value={network.id}>{network.name}{network.family === "evm" && network.chainId ? ` · chain ${network.chainId}` : ""}</option>)}
            </select>
          </div>}

          <div className="rounded-xl border border-border/80 bg-background/55 p-4" data-testid={`wallet-network-${selectedNetwork.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground">Selected network</p><p className="mt-1 text-sm font-bold">{selectedNetwork.name}</p><p className="mt-1 font-mono text-[10px] text-muted-foreground">{selectedNetwork.family === "evm" && selectedNetwork.chainId ? `EVM chain ID ${selectedNetwork.chainId}` : selectedNetwork.family}</p></div>
              {selectedWallet ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800"><Check className="h-3 w-3" />Saved</span> : <span className="rounded-full bg-muted px-2.5 py-1 text-[10px] font-semibold text-muted-foreground">Not connected</span>}
            </div>
            {selectedWallet && <div className="mt-3 rounded-lg border border-border/70 bg-card px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Saved address</p>
              <p className="mt-1 break-all font-mono text-xs" title={selectedWallet.address}>{selectedWallet.address}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">Last updated {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(selectedWallet.updatedAt))}</p>
            </div>}
            <button type="button" onClick={() => void connectSelectedWallet()} disabled={isPending || Boolean(pendingForSelectedNetwork)} data-testid="button-connect-wallet" className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-55">
              {isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <WalletCards className="h-3.5 w-3.5" />}
              {isPending ? "Waiting for wallet…" : saveButtonLabel}
            </button>
          </div>

          {pendingForSelectedNetwork && <form onSubmit={verifyCode} className="rounded-xl border border-amber-300/70 bg-amber-50/70 p-4" data-testid="form-wallet-change-otp">
            <div className="flex items-start gap-3"><MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" /><div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-amber-950">Verify this address change</h3>
              <p className="mt-1 text-xs leading-5 text-amber-900">A six-digit code was sent to your verified account email. Your current saved address remains active until verification succeeds.</p>
              <p className="mt-2 break-all font-mono text-[10px] text-amber-950">New address: {pendingForSelectedNetwork.address}</p>
              <label htmlFor="wallet-change-otp" className="mt-3 block text-xs font-semibold text-amber-950">Email verification code</label>
              <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                <input id="wallet-change-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="h-10 w-full rounded-lg border border-amber-300 bg-white px-3 font-mono text-sm tracking-[.3em] outline-none focus:ring-2 focus:ring-amber-600/20 sm:max-w-[180px]" placeholder="000000" required />
                <button type="submit" disabled={isPending || otpCode.length !== 6} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#765600] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {verifyChangeOtp.isPending && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}Verify and save
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void resendCode()} disabled={isPending || resendSeconds > 0} className="text-xs font-semibold text-amber-900 underline-offset-4 hover:underline disabled:opacity-50">{resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : "Resend code"}</button>
                <span className="text-[10px] text-amber-900">Expires {new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(new Date(pendingForSelectedNetwork.expiresAt))}</span>
              </div>
            </div></div>
          </form>}
        </>}

      {notice && <div role={notice.kind === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs leading-5 ${notice.kind === "error" ? "border-destructive/25 bg-destructive/5 text-destructive" : "border-primary/20 bg-primary/[.035] text-primary"}`} data-testid={`notice-wallet-${notice.kind}`}>
        {notice.kind === "error" ? <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
        <span className="min-w-0 flex-1 break-words">{notice.text}</span>
        {notice.kind === "error" && <button type="button" onClick={() => void copyError()} className="inline-flex shrink-0 items-center gap-1 rounded-md border border-destructive/20 px-2 py-1 text-[10px] font-semibold"><Copy className="h-3 w-3" />{copied ? "Copied" : "Copy details"}</button>}
      </div>}

      {!compact && <div className="border-t border-border/70 pt-4">
        <p className="mb-3 text-xs font-semibold">Saved wallet addresses by network</p>
        {!wallets.data?.items.length ? <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">No wallets are saved yet. Choose a network above and connect its browser wallet.</p> :
          <div className="grid gap-2 sm:grid-cols-2">{wallets.data.items.map((wallet) => <button type="button" key={wallet.id} onClick={() => {
            setSelectedNetworkId(wallet.networkId);
            setNotice(null);
            setCopied(false);
          }} className={`min-w-0 rounded-lg border px-3 py-2.5 text-left transition-colors ${wallet.networkId === selectedNetworkId ? "border-primary/40 bg-primary/[.04]" : "border-border/70 hover:bg-secondary/40"}`} data-testid={`button-wallet-select-${wallet.networkId}`}>
            <span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold">{wallet.networkName}</span><Check className="h-3.5 w-3.5 shrink-0 text-primary" /></span>
            <span className="mt-1 block truncate font-mono text-[10px] text-muted-foreground">{shortenAddress(wallet.address)}</span>
          </button>)}</div>}
      </div>}
    </div>
  </section>;
}
