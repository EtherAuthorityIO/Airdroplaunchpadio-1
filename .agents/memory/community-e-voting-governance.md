---
name: Community E-Voting governance
description: Confirmed Airdrop Launchpad voting, reward, role, and rollout rules.
---

Confirmed project rules for Community E-Voting:

- Automatically create one linked draft voting campaign from the existing project listing. Do not ask owners to re-enter project information.
- Global Admin E-Voting control defaults to Required = ON. Admin may explicitly bypass E-Voting for a specific project by recording actor, reason, and timestamp; bypassed projects hide the E-Voting task publicly.
- Project Owners can edit and submit their linked voting-campaign draft for Admin review; Admin retains the final decision.
- Put E-Voting Reward Configuration in the Project Listing Form. Project Owners configure the reward token, total E-Voting reward allocation, and distribution rules using the internal E-Voting destination (never an external link).
- Default voting period is 3 days. A project with strictly more than 51% positive votes qualifies for the next approval/listing stage; 51% or less does not qualify. Meeting >51% is advisory and never automatically approves a project without Admin decision.
- E-Voting appears as Task 1 (Community E-Voting) when the project runs, auto-completes once verified, and tracks E-Voting reward status (Eligible, Pending, Distributed, Failed) separately from other project task rewards.
- Only registered users with verified wallets can participate. Enforce one wallet per user per campaign and prevent duplicate votes through the same wallet or account.
- Normal project task rewards go to registered users only after configured campaign tasks are completed and verified; link or QR interactions alone do not qualify. Keep reward configuration, funding verification, eligibility, and distribution separate, reuse the existing Task & Reward payout process, and never credit a reward without verification.
- Configure rewards dynamically per task: Admin sets ALC task amounts for the official campaign; Project Owners set token and amount for each project-campaign task, and Admin approves the configuration before publication. Do not hardcode amounts.
- Show task reward amounts and separate completed-task, eligible-reward, claimed-reward, and pending-reward states. Prevent duplicate task completion and reward distribution.
- Public voting pages show aggregate totals only, not voter lists or wallet addresses.
- Only Admin and Super Admin may access campaign review and reports; no staff role receives voting access. Final project decisions, global reward settings, and critical contract/governance settings remain Admin-only.
- Preserve confirmed on-chain votes in aggregate totals after account removal; detach the vote from account history instead of deleting the confirmed record.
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

**Why:** The user confirmed per-campaign minimum participation, the recommendation rule, Project Owner edit/submission rights, task-based reward eligibility, dynamic reward configuration, reward-status visibility, and aggregate-only public voting totals.

**How to apply:** Apply these rules in E-Voting permissions, campaign reward configuration, privacy-safe public results, and verified payout checks.

**Why:** a confirmed chain event is immutable, so account deletion must not silently change campaign totals.

**How to apply:** Keep the confirmed event and its permit-backed validation record; clear the optional account association when the account is removed.
