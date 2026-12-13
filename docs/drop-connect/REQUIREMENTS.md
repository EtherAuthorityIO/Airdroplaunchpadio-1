# Airdrop Launchpad — Complete Requirements

**Status:** specifications, not implemented features. DC identifiers correspond one-to-one with all 27 numbered source sections; bullets retain the detailed obligations. Rule IDs, responsibility groups, platforms and planned evidence are mapped in [traceability](TRACEABILITY.md).

## DC-01 — Project and panel model

- Airdrop Launchpad (airdroplaunchpad.com) is the international crypto airdrop launchpad, updating the existing project, with a professional, dynamic and responsive interface.
- Deliver exactly three panels: User, Project Desk (Project Owner) and Admin. Super Admin is a protected role **inside Admin**, retaining full application permissions and subordinate-admin/permission management.
- One common login displays the three panel choices. Backend account status, role grants and owner approval determine admission; selecting Admin never creates privilege.
- Preserve no direct Admin/Super Admin links on the public front page; its common login may contain the required Admin choice. Preserve a footer Project Listing link to Project Desk.
- Retain the originally requested public Home, About, Projects, Supported Networks, How It Works, FAQ, Contact, Terms, Privacy and Financial Risk Disclosure routes with real published content/actions; legal approval remains a separate gate.

## DC-02 — Login, registration and email registry

- Support email login, verified email-link flows, email OTP, Google/Gmail login and OTP-based login/registration verification. Preserve real forgot/change/reset-password, logout and secure-session journeys where applicable.
- Retain approved password, MFA, session, bootstrap and recovery controls. Google login is an additional requested method, not permission to remove independent email/password accounts.
- Persist registered and subscribed contacts in Admin Email Section with correct identity/subscription state. Admin can send authorized emails and notifications; dashboard notifications must persist for their recipients.
- Validate email ownership and inputs; detect Gmail plus-address variations and duplicate/suspicious accounts. Define canonical Gmail identity separately from display/delivery address, atomically enforce uniqueness, and do not strip plus tags indiscriminately from unrelated providers.
- Add backend abuse controls and reviewable suspicious-account handling; email validation alone cannot guarantee that every human is genuine. Select country during registration as required by DC-19.
- Provider capability, identity-linking/canonicalization and real email delivery must be confirmed before accepting this step; do not create a second password store or silently bypass provider limitations.
- Retain the centralized permission-controlled provider/sender/template/version/delivery section for verification/OTP/reset/security/login, campaign announcements/start/end/approval, task/reward/claim/referral and platform messages. Respect consent/preferences and distinguish queued, accepted, delivered where observable, bounced and failed.

## DC-03 — User panel and initial official-campaign gate

- Verified users access their own dashboard, header/footer, navigation, profile, change/forgot password, notifications, Referral Zone, wallet management, campaign dashboard, rewards and claim information.
- Initially show only the official Airdrop Launchpad promotional campaign. Other project listings unlock only after backend-verified completion of its required promotional tasks.
- Apply the gate to API discovery/detail/search and relevant participation paths, not just hidden cards. Do not use a browser flag to unlock listings.
- The precise anonymous-public visibility and gate behavior when the official campaign is disabled, unavailable or revised require the policy in G-04; never silently invent a bypass or permanently lock out users.
- Preserve own participation/activity history, notification read/preferences and ledger-derived reward histories. Required metric definitions, including “new,” must be approved rather than seeded with arbitrary windows.

## DC-04 — Dashboard layout and discovery

- Upper section shows the current campaign scenario and relevant information. Lower section shows available airdrop listings under Active, Upcoming and Completed.
- Show actual campaign information, rewards, blockchain network and timer. Search and network filtering must query the authorized dataset and respect the initial gate.
- Show meaningful loading, empty, error and refreshed states; counts/rewards/status cannot be fabricated.

## DC-05 — Project Desk registration and approvals

- Owners register, log in and manage only their own projects/campaigns, subject to approved owner/access policy.
- Listing form includes project name/description/logo/banner; token name/symbol/details/contract address; blockchain network; smart-contract details; website and social links; explicitly approved additional required metadata only.
- Validate and persist fields/assets; after project details proceed to campaign configuration, then submit for Admin verification/approval.
- No public project visibility before approval. Admin may edit, disable, enable, lock and manage projects with permission/audit and state/version checks.
- Unapproved or suspended owners cannot bypass restrictions through direct requests or exports.

## DC-06 — Campaign configuration and timers

- Owners configure name, description, start/end dates and times, timer, tasks, per-task rewards, referral rewards, token distribution, blockchain information and gas payer.
- Validate dates, asset/network compatibility, reward configuration and funding prerequisites on the backend. Persist owner edits subject to Admin's permissions and lock/reapproval policy.
- Admin may edit, lock, enable or disable campaigns with history. Display the configured timer consistently on campaign/dashboard surfaces; remove the timer when it expires without erasing campaign information/history.
- Define timezone, lifecycle/reapproval and post-edit participant treatment before activating these behaviors.
- Retain the originally requested New Token and Existing Token Promotion campaign types and participant limits/eligibility conditions. Rejection, suspension and cancellation record reasons/history; resubmission/resume policies require approval.

## DC-07 — Social and daily tasks

- Configure Telegram Channel, Telegram Group, X/Twitter, Instagram, Facebook, Medium, YouTube Channel, Daily Tapping and other explicitly supported task types.
- Every task has its link where applicable, instructions, token reward and completion state; owners set each reward independently and the backend totals task rewards.
- Show task name, instructions, social link, reward and actual completion/verification status. Clicking opens/tracks the link and gives visible feedback, but does not fabricate a completed follow/join/subscription or earned reward.
- A click-only task can complete only if explicitly defined as a tracked-visit task; otherwise require a genuinely supported verifier or an explicitly approved evidence-review method. Unavailable verification is explicit.
- Keep project social icons/links usable after task completion. Daily tapping requires approved occurrence/timezone/limits and backend validation.
- Non-conflicting originally requested types remain scoped: Discord, TikTok, website/click-through/external page, registration/email verification, daily mining/tap, cipher and daily Q&A. Their real verifiers/answers/occurrences and Required/Optional designation need the same approved policies; unconfigured types cannot pretend to work.

## DC-08 — Owner analytics and reports

- Own-campaign analytics include participants, link clicks, task-wise participation/completions/rewards, total allocation, referral distribution, performance, reward claims and remaining token balance.
- Generate detailed reports from authoritative records with owner scope on every query, export job and downloadable result.
- Separate allocated, reserved, distributed and observed on-chain quantities; never invent a common fiat/token value.

## DC-09 — Gas fee configuration

- Participants sign campaign claims with their own non-custodial wallet and pay network gas; persist this model and show it before claim confirmation.
- Project-owner gas sponsorship is not approved for the current implementation. Do not offer or advertise it; merely transferring reward tokens is not proof of native-gas funding.
- User-paid gas requires the user's correct-network wallet and explicit consent. Display the arrangement and current fee information before confirmation.
- Missing or insufficient gas funding blocks execution safely and alerts the appropriate owner/Admin; do not promise free transactions on unsupported chains.

## DC-10 — Fifteen-chain integration scope

- Support fifteen configured blockchain networks. The user selected this complete network set: Ethereum, Solana, Base, TRON, BNB Smart Chain, Hyperliquid, Bitcoin, Arbitrum One, Robinhood, Monad, Polygon PoS, Ink, Avalanche, Stellar and NEAR Protocol. The five specifically named earlier remain required. Network identifiers, testnets, wallet/RPC providers, per-network capabilities and finality policies still require confirmation; the selected names alone do not establish integration readiness.
- Prepare real backend adapter/configuration and contract attachment interfaces. Distinguish TRON's address/signature/resource model from EVM; additional families depend on the final matrix.
- Owners can see their associated campaign contract address. No made-up addresses, deployment, RPC availability, compatibility or finality claims.
- Supplied contracts must be compatible with partial claims and campaign-funded referral/gas arrangements before real execution is enabled.

## DC-11 — Wallet connection and management

- At claim time require a wallet compatible with the campaign's network. If none is saved, request connection; persist verified network-specific address ownership in the user's profile.
- For browser use, the user selected injected/browser-extension wallets. Native wallet handoff and supported providers on Android/iOS remain separate decisions.
- Users manage separate addresses per supported network. Changing a saved address requires real email OTP and ownership validation of the replacement, with expiry/replay/attempt controls.
- Bind authorization/reservations to the approved recipient and network; an address edit cannot redirect an already authorized claim. Pending-claim/address-change handling is an explicit policy gate.
- Never request or store user keys/seed phrases; backend identity/address association is not proof of wallet ownership without a real challenge/signature flow.

## DC-12 — Genuine partial-claim lifecycle

- Claim eligible completed tasks without requiring completion of all available tasks. Preserve newly eligible unpaid rewards for subsequent claims.
- Before authorization, backend checks task evidence, eligibility and unpaid amount, wallet ownership and selected network; returns reward amount and gas arrangement.
- User confirms, relevant contract transaction is initiated with wallet consent, and backend verifies execution, expected recipient/asset/amount/event, chain-specific finality and indexing.
- Only confirmed evidence settles the claim and ledger. Display processing, pending confirmation/indexing, success, failure and retry/reconciliation states accurately.
- Partial claims and concurrent requests cannot pay any entitlement twice or exceed the funded allocation.

## DC-13 — Two attempts per claim batch

- User clarification supersedes the source's one-success-per-campaign-wallet restriction: **partial claims, two attempts per claim batch**.
- Keep a stable backend batch identity and entitlement snapshot. Retry, app restart, request-key changes or a new device cannot recreate the same unpaid batch to evade its two-attempt limit.
- Reject a third counted attempt atomically, including concurrent requests. A later batch may contain only newly eligible unpaid entitlements; the same wallet may participate in other campaigns.
- Repeated status checks and idempotent replays do not themselves initiate another transaction. Exactly what consumes an attempt (for example wallet rejection versus broadcast failure) requires G-05 approval.
- Unknown transaction outcomes stay reserved/reconciling; timeout is not proof of failure or permission for a double-paying retry. Contract enforcement must match backend entitlement/replay rules.

## DC-14 — Airdrop Promotion Network

- Five-level referral system is named **Airdrop Promotion Network**; its user-dashboard section is **Airdrop Panelist**. Provide every registered user a unique referral link.
- Allow unlimited direct Level 1 referrals; subsequent parent relationships populate Levels 2–5. Persist the graph, approved visibility and reward history; prohibit self/circular/replayed attribution.
- Campaign setup separates Task Rewards and Referral Rewards. Owner enters the configured campaign referral amount; divide it equally among five levels (250 → 50 each is an example, not a default).
- When a referred user completes an eligible task and earns its campaign reward, evaluate rewards for the qualifying five-level chain, funded by that campaign.
- Display authoritative calculations/distributions. Per-task versus campaign-total reward basis, missing uplines, qualification, rounding, caps, corrections and insufficient funds require G-06; no legacy platform-only funding rule applies.

## DC-15 — Official Airdrop Launchpad campaign

- Maintain a separate permanent official promotional campaign named **Airdrop Launchpad**, using planned symbol ALC.
- Display a highlighted full-width row above ordinary owner campaigns on the main site and user dashboard; ordinary listings remain a separate section, subject to the user gate.
- Admin separately controls official tasks/links/rewards/distribution, timer/start/end, status, enable/disable, announcements and news.
- Use the same genuine task/claim services, not special fake completion. “Permanent” refers to identity/placement; configurable active dates/status still govern eligibility. Disabled/expired gate behavior requires G-04.

## DC-16 — Funding, balance monitoring and exhaustion

- Owner funding screen shows the actual attached distribution contract address, total campaign/task/referral allocation, required token funding, current contract token balance, remaining/reserved balance and possible eligible-user capacity.
- Calculate capacity from precise approved per-user liabilities, including referral/gas obligations where applicable. The source's 100,000 / 1,000 = 100 example is conditional, not a universal formula.
- Refresh campaign balance/analytics every five minutes using real chain observations with timestamps and stale/error states.
- Track deposited, allocated, distributed, reserved and remaining quantities separately. Notify owner and Admin when reward balance is insufficient, including the supplied “Campaign Balance Low” message and owner-paid gas shortfalls where applicable.
- Exhausted available distribution balance makes the campaign inactive and moves it into the appropriate completed category; preserve unpaid liabilities/reservations and history rather than erasing them.
- Low-balance threshold, exhaustion/resume/replenishment semantics, overdue jobs and maximum tolerable stale-data behavior require G-07.

## DC-17 — Supplied smart-contract configuration

- Provide working, validated configuration for distribution contract address, network, token contract and required metadata/ABI or equivalent, plus reward/referral distribution and balance-monitoring integration structures.
- Owners/authorized Admin attach supplied addresses and see validation state; protect edits with approval, permissions and audit. No invented contract addresses.
- Contract adapters expose real capability checks, network/token identity, gas arrangement, partial entitlement/replay enforcement, transaction submission/monitoring and reconciliation.
- Contracts are created/provided separately. Until approved compatible contracts/providers exist, execution is explicitly unavailable—not mocked success. Configuration/integration acceptance does not count as live-claim acceptance.

## DC-18 — Dynamic campaign sorting

- Public and authorized user views provide Active, Upcoming and Completed sections with working search/network filters.
- Automatic ordering prioritizes earlier listing date and higher token benefits/rewards. Admin can set explicit first/second/third/etc. order.
- Define precedence, deterministic ties and how different token quantities can be compared before implementing ranking; do not invent cross-token exchange rates.
- Preserve official campaign placement, approval, gate, lifecycle and eligibility restrictions regardless of sorting.

## DC-19 — Real live community activity

- Public-before-login and authenticated user surfaces show privacy-safe actual platform activities in bottom-right popups: joins/country, tasks, rewards, claims, deposits or withdrawals only when such genuine events exist.
- Registration captures selected country; persist it with the appropriate activity context. Never invent names, countries, financial events or extra deposit/withdrawal product capabilities from example messages.
- Admin enables/disables notifications and configures one, two or three per minute, maximum frequency and display timing. Default live display is enabled; each popup lasts five seconds.
- Skip excess events beyond the configured limit rather than replaying a misleading backlog. Also maintain a continuously updating latest-20 activity section.
- Popup throttling does not truncate the latest-20 list: that list independently tracks the latest permitted actual activities.
- Event permissions, country/privacy consent, public redaction, duplicate suppression, stale-event cutoff and rate-window semantics require the approved publication policy.

## DC-20 — Admin control and permissions

- Manage users/owners, approvals, project locks, campaigns/editing/enable-disable/sorting, official campaign/ALC, email/notifications, social configuration, blockchain/contracts, reward/referral/balance monitoring, analytics/reports, queries/chat and footer.
- Admin can access and manage projects/campaigns only through approved granted permissions; Super Admin has all application rights inside this panel and manages subordinate accounts/grants.
- Enforce permission and fresh MFA where required on every page/API/job/export; maintain sensitive-action audit and current revocation checks. No generic database/ledger bypass.
- Keep routine activity for the confirmed 15-day window; sensitive financial/security/recovery evidence has separately approved retention and is excluded from routine deletion.
- Retain authorized user/owner suspension/reactivation, evidence review/disputes and scoped user/owner/Admin financial/security/audit exports. Final subordinate/specialist roles and financial powers are decisions, not automatic grants.

## DC-21 — Owner–Admin communication

- Project Desk provides owner queries, campaign-related queries, live chat and conversation history.
- Admin can view/respond within authorized scope. Persist participants/messages/status and enforce owner isolation; owners cannot read another project's private conversations.
- Sending and delivery/failure states, authorization, moderation and message limits must be specified, not represented by decorative chat buttons.

## DC-22 — Footer and social settings

- Admin configures footer social URLs; display the matching icon only for a valid configured URL, and hide it when absent.
- Validate URLs/schemes; apply changes dynamically across clients without exposing secret configuration.
- Footer includes Live Chat, separate Query/Support and Project Listing/Project Desk entry, plus other explicitly approved information only.
- Owner/User clients cannot mutate these Admin settings; authorized changes require current permission checks and audit.

## DC-23 — Live chat and categorized support

- Provide direct internal chat with persisted history and an external Telegram redirection option when configured. Clearly indicate external handoff; it is not internal-message delivery.
- Provide a separate Query form with Airdrop, Referral, Project and explicitly configured supported categories.
- Admin receives and responds to queries; users can see their own conversation/status and actual feedback. Rate limits and access boundaries apply to anonymous/authenticated entry policies.
- Chat mode selection, retention, offline/unconfigured handling and support operations require G-11; no dead chat control or fake agent.

## DC-24 — Feedback and copyable errors

- Every action displays meaningful processing/loading, validation, success/error, transaction state and retry information where relevant.
- Errors expose the actual safe failure category/message and correlation reference with a working Copy option on website, Android and iOS.
- Do not expose credentials, OTPs, stack traces, private account existence or raw provider/database payloads under “actual error information.” Keep restricted diagnostics correlated server-side.
- Copy handles browser clipboard denial and native clipboard behavior with honest feedback, not silent success.

## DC-25 — Cross-platform design quality

- Website, Android and iOS share the same core functionality and business flow; responsive web is not a substitute for installed mobile apps.
- Professional international appearance, consistent modern colors/quality, dashboards, smooth navigation, clear campaign/reward cards, wallet and claim UX.
- Use the supplied Airdrop Launchpad brand kit for logos and other project visuals; follow its Teal/Pine/Mist palette, typography, background variants and clear-space/minimum-size rules. Support desktop/tablet/mobile website layouts and real Android/iOS device navigation, safe areas and accessibility.
- Deep links, Google/email verification, OTP, wallets and transaction-return flows must work on each platform, not only browser screenshots.

## DC-26 — Genuine backend and contract boundaries

- Persist real backend/database state for tasks, calculations, referrals, wallets, balances/status, eligibility, transaction verification, approvals and activity.
- Browser/mobile values never confer identity, permission, completion, money or claim success.
- Supplied contracts remain a separate input; provide real integration/configuration boundaries without claiming a successful token claim before verified chain evidence.
- Each development step must fully implement and verify every in-scope action, permission and state; no demos, unfinished placeholders, deferred in-step work or unrequested additions.
- Retain versioned Terms/Privacy/Financial Risk publication, immutable version-specific consent/acceptance and approved privacy/deletion/legal-hold handling; nothing here substitutes for qualified legal approval.

## DC-27 — Delivery scope and shared behavior

- Deliver the Airdrop Launchpad Website, Android Application and iOS Application. All three use one shared backend and domain rules.
- Maintain cross-platform parity evidence for the three panels and all applicable business flows. Administrative actions may have platform-appropriate layouts, but are not silently omitted from mobile.
- Approval of this baseline does not itself authorize all implementation, paid services, contract/fund operations, publishing or app-store submission. Accept each authorized delivery step before beginning the next.
