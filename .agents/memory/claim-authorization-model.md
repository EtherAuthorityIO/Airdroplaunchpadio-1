---
name: Campaign claim authorization
description: User-approved signing and gas-payer model for campaign reward claims.
---

Participants authorize each reward claim through their own wallet and pay the network gas. Do not store signing keys or submit transactions with a platform-managed signer. This decision does not specify a chain, contract address, ABI, claim function, funding model, or deployment.

**Why:** The product owner selected “User signs and pays gas” on 2026-12-14.

**How to apply:** Use this model for claim flows, while keeping transaction execution unavailable until a real supported network, contract, interface, funding state, and verification path are configured and tested.
