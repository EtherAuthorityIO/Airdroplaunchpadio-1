---
name: Community E-Voting governance
description: Confirmed Airdrop Launchpad voting, reward, role, and rollout rules.
---

Confirmed project rules for Community E-Voting:

- Automatically create one linked draft voting campaign from the existing project listing. Do not ask owners to re-enter project information.
- Put E-Voting Reward Configuration first in the existing listing reward section. It is enabled and mandatory by default while global Admin policy requires it; Admin can change the policy for future listings.
- Check minimum confirmed participation before positive-target attainment, then compare positive and negative votes. Meeting the target only makes the project eligible for Admin review.
- Only registered users with verified wallets can participate. Enforce one wallet per user per campaign and prevent duplicate votes through the same wallet or account.
- Keep reward configuration, funding verification, eligibility, and distribution as separate states. Reuse the existing Task & Reward payout process; never credit a reward without verification.
- Staff may view and review campaigns and access authorized reports. Final project decisions, global reward settings, and critical contract/governance settings remain Admin-only.
- BNB Smart Chain is the target. Use Testnet before any separately approved Mainnet deployment.
- Keep voting unavailable until a verified BSC Testnet contract and its configuration exist. App design approval does not authorize contract deployment, mainnet activation, or movement of funds.
- Keep E-Voting out of the Admin Project Management navigation until its implementation exists; do not show an empty placeholder as working functionality.
- Use 10,000 as the default positive-vote target for each campaign.

**Why:** the user approved the application implementation plan but did not authorize live blockchain operations; no verified voting contract is available in this project.

**How to apply:** enforce the rules in server authorization, database constraints, the contract, and event verification. Do not promise one-human-one-vote across separate accounts without an approved identity-proof policy. Keep chain-dependent controls inactive until the verified Testnet gate is met and separately authorized.

**Why:** The user selected “Exclude until implemented” after the current project audit found no E-Voting module.

**How to apply:** Keep existing campaign reward, claim, and funding tools available in the consolidated workspace. Add voting navigation only after the voting implementation exists and has been approved.

**Why:** The user confirmed 10,000 as the default positive-vote target.

**How to apply:** Initialize the campaign target to 10,000 positive votes while preserving minimum-participation checks and Admin’s final decision.
