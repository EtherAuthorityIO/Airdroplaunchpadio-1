# Public Website Audit

**Audit date:** 2026-12-15  
**Environment:** Replit development preview  
**Scope:** Public Airdrop Launchpad website, including its separately server-rendered blog pages. The mobile app and authenticated User, Project Desk, and Admin panel audits were excluded. No production endpoint was used; no production data was queried or changed. No write/account form was submitted and no deployment was initiated. Read-only GET search/filter parameters were tested.

**Development-side note:** Public blog GET requests run the existing scheduled-publication hook, and normal visits may create development-only analytics. The audit did not manually publish or edit blog content. Any due development post could have been processed by the existing GET behavior.

## Executive summary

- Completed 108 route-and-viewport checks: 18 URL attempts at each requested width. Redirects resulted in 17 distinct final paths.
- After corrections, every checked route had zero horizontal overflow and zero detected overlap with visible page controls.
- Fixed verified public-site defects: browser-alert placement, activity-popup overlaps, a broken E-Voting footer target, and a temporary Admin link exposed in the public blog footer.
- Development data still contains malformed public copy and a malformed published blog excerpt/category label. I left those values unchanged because the approved replacements are unknown.
- Campaigns, voting ballots, calendar events, and official-information content are absent in development, limiting tests of data-backed interactions.

## Responsive checks

Each route attempt was checked at every requested width. The browser measured document width against viewport width and checked visible headings, links, inputs, selects, buttons, and summaries against the notification overlays.

| Width | Height | URL attempts | Horizontal overflow | Content/control overlap after fixes |
|---:|---:|---:|---:|---:|
| 1920px | 1080px | 18 | 0 | 0 |
| 1440px | 900px | 18 | 0 | 0 |
| 1024px | 900px | 18 | 0 | 0 |
| 768px | 900px | 18 | 0 | 0 |
| 390px | 844px | 18 | 0 | 0 |
| 360px | 800px | 18 | 0 | 0 |

**Result: PASS.** The final browser sweep had no evaluation errors, horizontal overflow, or detected overlap in 108 checks.

## Page and feature results

| Area | Status | Evidence |
|---|---|---|
| Public route loading | **PASS** | All 18 route entries loaded with HTTP 200 documents, including `/blog` and `/blog/about-airdrop-launchpad`. `/login` and `/support` routed anonymous visitors to sign-in. Two public project-detail routes rendered. |
| Responsive layout | **PASS** | The 108-check matrix found zero overflow or visible-control overlap at all six exact widths. |
| Header and home controls | **PASS** | At 390px, the home menu expanded, exposed its links, and navigated to discovery. Analytics and FAQ controls expanded and revealed content. |
| Footer and in-page links | **PASS** | Discovery section anchors, all 13 Stay Safe anchors, and home campaign/FAQ anchors resolved. React and blog E-Voting footer links now lead to `/community-voting`. The public blog footer no longer exposes its temporary Admin login shortcut. Telegram links include new-tab safety attributes; external destinations were not opened. |
| Discovery search and filters | **PARTIAL** | A no-match search worked and “Clear all filters” restored an empty search and automatic sort. The read-only campaign endpoint returned `total: 0` and `items: []`, so matching results, sort order, pagination, and campaign-card actions could not be checked against live development entries. |
| Project discovery and details | **PARTIAL** | Discovery listed two public project-detail links and both pages loaded. The pages reported no public campaign details, so task and participation actions were unavailable. |
| Community activity | **PASS** | Notices showed “Historical activity · not live” and “Demo example · not real activity.” Component tests cover dismissal and timed removal. The final viewport sweep found no remaining overlap. |
| Community E-Voting | **BLOCKED** | The public page loaded, but the read-only campaigns endpoint returned `items: []`. There was no ballot or vote control to test; no wallet action was attempted. |
| Calendar | **PARTIAL** | Previous/next month and Today worked: December 2026 → January 2027 → December 2026. The Upcoming group expanded. The December events endpoint returned zero items, so event selection and data-backed filters were unavailable. |
| Stay Safe guide | **PASS** | The public guide and all table-of-contents anchors loaded. Anonymous visitors saw a sign-in notice instead of the private report form. No report was submitted. |
| Official information | **PARTIAL** | The empty state rendered correctly. The read-only endpoint returned null roadmap, token, and airdrop sections, so documents and section links were unavailable. |
| Public blog search and filters | **PASS** | `/blog` and article routes returned HTTP 200. Airdrop + category + oldest filters returned the published article; a unique no-match query showed “No articles match these filters.” |
| Public blog article controls | **PASS** | A real browser click on Copy link displayed “Link copied to clipboard.” The blog footer’s Airdrop Alert button opened its preference panel. Newsletter fields were checked but not submitted. |
| Public blog content | **FAIL** | The single development article has a generic “Airdrop Launchpad” title, repeated document title “Airdrop Launchpad · Airdrop Launchpad,” excerpt “hello welcome at @@@@@@@@@@,” and category label “airdrop luanchpad.” These content values need approved corrections; I did not edit them. |
| Newsletter | **PARTIAL** | The footer form has an email field and required consent checkbox. No email was submitted, so provider delivery and confirmation remain unverified. |
| Sign-in, sign-up, password reset | **PARTIAL** | Public forms rendered. OTP, password, and account actions were not submitted, so delivery and authenticated flows were not tested. |
| Support and private preview | **BLOCKED** | `/support` routed anonymous visitors to sign-in. The private safety-guide draft endpoint returned HTTP 401 without exposing draft content. Authenticated support and private preview were not tested. |
| Public ticker, footer, and contact copy | **FAIL** | Development settings returned malformed-looking ticker text beginning “hello dgg.....welcome at airdrop launch pad .......” and footer text “helllo welome....@@@@@@”. The configured support mailbox uses an `adcb.com` domain that appears unrelated to the product. I left these values unchanged because the approved copy and contact address are unknown. |
| Mobile app and protected panels | **NOT TESTED** | Explicitly excluded: mobile app, User Dashboard, Project Desk, and Admin panel audits. |
| External destinations and form delivery | **NOT TESTED** | Telegram and other external sites were not opened. Newsletter, safety report, sign-up, and password-reset forms were not submitted. |

## Verified corrections and retests

1. **Browser-alert shortcut:** Removed its fixed placement that covered public controls. The footer alert button opens the panel and scrolls the in-flow control into view. Retested with a focused browser interaction and across the viewport matrix.
2. **Community activity overlays:** Fixed verified collisions on About at 360px, project details at 1440px, voting at 1024px, Calendar at 1440px, Stay Safe at 1440px, and the blog filter area at 360px. Notifications now flow in the document on small screens and affected content pages; the SSR blog iframe switches to document flow at widths up to 640px.
3. **E-Voting footer links:** Both the React footer and server-rendered blog footer previously pointed at a missing `/#e-voting-airdrops` anchor. They now link to `/community-voting`.
4. **Public blog Admin shortcut:** Removed the temporary Admin login link from the public server-rendered blog footer; protected panels were not opened or tested.

## Verification

- Frontend and API TypeScript typechecks: **passed**.
- Frontend component suite: **59 files, 287 tests passed**.
- API blog tests: **3 tests passed**, including footer-link and mobile-popup markup checks.
- Frontend production build: **passed**. Vite reported existing source-map and large-chunk warnings; neither failed the build.
- Final route/viewport matrix: **108 checks, no browser-evaluation errors, no horizontal overflow, and no remaining detected content overlaps**.
- Production data queried or changed: **none**.
- Deployment or publication action initiated: **none**.

## Items needing approved data

The remaining **FAIL** findings need approved running-news text, footer copy, public support contact, and blog article/category content. I did not infer or change those values.
