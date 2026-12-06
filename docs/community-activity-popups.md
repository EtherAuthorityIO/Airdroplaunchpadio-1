# Community activity popup behavior

The existing community activity API, dispatcher, Admin controls and website
popup component are reused. No parallel social-proof service or seeded users
are introduced.

## Sources and switching

- **Recorded activity:** enabled real events recorded within the last minute.
  Pending and rate-skipped fresh events also suppress idle examples, so a full
  dispatch budget never causes the site to substitute demo claims.
- **Historical activity · not live:** original recorded message, country when
  available, and original date/time. Similar historical messages are deduplicated.
- **Demo example · not real activity:** display-only example copy when fewer
  than three distinct historical messages are available. Examples have no
  country or event timestamp and never describe a successful financial action.

The website polls the existing endpoint every three seconds. A live response
clears the visible fallback and pending fallback timer, then resumes actual
dispatched events. Once no enabled real event has occurred for a minute,
fallback resumes automatically. Network errors/offline pause hide popups
rather than continuing to claim that a stale feed is live.

## Controls, timing and repetition

Admin → Live activity settings controls visibility, eligible types, live rate,
spacing and duration. Defaults remain enabled and five seconds. Duration is
five or six seconds; the migration converts a legacy seven-second setting to
six. The website shows one popup at a time with enter/exit transitions.

Live events retain the existing backend one-to-three-per-minute limit.
Fallback uses the corresponding 60/30/20-second interval or the configured
minimum interval if greater. It has a separate display clock so an idle
example never consumes a real event's delivery allowance. Consequently,
a real event may immediately replace an example during a source transition.
Rotation is remembered in session storage across navigation. A single
available historical item cannot repeat more often than every two minutes.
Disabling all event types also disables fallback; disabled financial types
are never replaced with invented financial examples.

## Real page activity and privacy

Public blog document requests and public project-detail requests emit actual
page-visit activity. Bots, HEAD requests, empty user agents, DNT and GPC are
excluded. Country information comes only from an active verified signed-in
profile; anonymous visits do not receive invented geo information.
These request events are not unique-person counts and do not change project
unique-visitor metrics. Private Admin blog previews emit no public events.

Public blog pages reuse the website's popup component in a small transparent
same-origin embed. This view deliberately does not mount a visitor tracker,
so loading the popup is not counted as another visit. Parent messages are
accepted only from that frame and the same origin.

Android/iOS consumers retain real-only `popupEvents`; fallback is a separate
API field so clients without provenance labels cannot accidentally present
examples as actual activity.

## Verification

Isolated database/API tests cover live/fallback switching, original historical
timestamps and read-only fallback requests. Component tests cover labels,
display/exit timers, spacing, immediate live preemption, persistent rotation,
Admin disable, errors and offline pause. Existing backend, website and mobile
controller regression tests remain applicable.
