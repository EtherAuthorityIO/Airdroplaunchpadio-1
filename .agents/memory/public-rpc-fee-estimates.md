---
name: Public RPC fee estimates
description: Free RPC history access and fee components needed for accurate EVM gas estimates.
---

As of 2026-12-13, a public RPC that serves the latest block may still deny 24-hour history or return incomplete receipt batches. Probe chain identity, historical blocks, and block-to-receipt parity before marking a network available. PublicNode's Base endpoint required an archive credential; the official Base public RPC served recent history but needed low request concurrency. Binance's public BNB dataseed returned complete historical receipt sets. Recheck provider behavior because free endpoints can change limits.

Base's observed total fee is `gasUsed * effectiveGasPrice + l1Fee + operatorFee`. Base receipts expose `l1Fee` but may omit `operatorFee`; query the Base GasPriceOracle at the sampled block or fail closed when a nonzero operator fee cannot be accounted for. Arbitrum receipts include `gasUsedForL1`; its fee uses `(gasUsed + gasUsedForL1) * effectiveGasPrice`.

**Why:** The user selected free public RPCs and requires real fee data with no fabricated or understated gas budget.

**How to apply:** Verify historical access and complete receipts on each chain; include documented chain-specific fee components, label network-wide samples as estimates rather than contract simulations, and report unavailable whenever a required component is missing.
