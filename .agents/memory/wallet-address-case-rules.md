---
name: Wallet address case rules
description: Network-specific case handling for wallet address comparison and OTP binding.
---

Compare EVM hex addresses and Bitcoin bech32 addresses case-insensitively. Keep Base58 addresses and Stellar StrKey addresses case-sensitive.

**Why:** EVM hex and bech32 are case-insensitive, while Base58 and StrKey encode case as part of the address. Lowercasing every network can mistake a different wallet for an unchanged one.

**How to apply:** Use the network's address format when comparing saved addresses or binding OTP challenges. Do not normalize all wallet addresses with a generic lowercase operation.
