# Universal browser push notifications

This is one website-wide Web Push channel, separate from the existing dashboard
bell and community activity popups. It does not send emails, native Expo pushes
or fabricated community activity.

## Activate and use

1. Sign in to Admin and open **Browser Push Notifications → Settings**.
2. Choose **Initialize keys**. The server creates one VAPID key pair. The private
   key is encrypted in the database and never returned to the browser.
3. Review the contact subject and notification lifetime, then enable delivery.
   Initialization alone does **not** enable delivery or send anything.
4. Open the website in a full browser tab. Embedded previews cannot reliably
   request permission; use the control's **Open in a new tab** link.
5. Open **Browser alerts → Enable Notifications**, then allow the native browser
   prompt. Permission is requested only from this explicit button click.
6. In Admin, create a notification, enter its title, message and optional HTTPS
   URL or relative path, and save a draft. Saving a draft never sends.
7. Optionally upload a PNG/JPEG/WebP image or icon. Save again to attach the
   confirmed upload. Images are limited to 5 MB/40 megapixels, decoded and
   converted to a separate immutable WebP object.
8. **Send Now** requires confirmation and snapshots currently enabled
   subscriptions. Alternatively save a future schedule; the editor shows the
   local time zone and UTC equivalent. Saving a schedule enables future delivery.
9. Review history and per-device results. Removing a notification cancels its
   schedule and pending submissions, but already processing requests may finish.
   Messages accepted by providers cannot be recalled.

Public homepage, SPA routes, User Panel and project pages share the same control.
Server-rendered blog pages load the same controller using a separate build entry,
not a permission-requesting iframe. Private blog previews do not load it.
Public community-popup-only embeds remain unchanged.

## What the statistics actually mean

- **Registered subscriptions** are browser/device records, not verified people.
- **Active subscriptions** are records currently enabled on the server.
- **Notifications sent** counts distinct notifications with at least one
  submission accepted by a push provider. Deleted items retain historical counts.
- **Accepted** means an actual successful HTTP response from the push service.
  Standard Web Push does not provide proof that the OS displayed the message.
- **Failed** includes definitive provider rejections; HTTP codes are retained.
- **Unknown** means a transport/interruption outcome could not be established.
  These submissions are not automatically retried, to avoid duplicate delivery.
- **Skipped** covers canceled, disabled or expired pending recipients.
- **Display requests** are browser reports after `showNotification` resolves.
  The OS can still suppress presentation. They are not confirmed delivery.
- **Clicks** are idempotent, capability-authorized browser reports. They can be
  missing and are not independently verified people or destination page views.

Do not relabel acceptance, display requests or clicks as confirmed successful
delivery. History includes timestamps and safe failure codes, never raw push
endpoints, encryption keys, provider bodies or management capabilities.

## Processing and security

- PostgreSQL persists settings, encrypted subscriptions, drafts, schedules,
  recipient snapshots, media metadata and individual delivery outcomes.
- The API worker processes schedules and pending submissions every three
  seconds while the backend is running. A paused/disabled channel does not
  dispatch new messages. Schedules therefore require a continuously running
  production backend; sleeping/stopped previews cannot promise scheduled times.
- Row locks, optimistic versions and a unique notification/subscription key
  prevent concurrent workers or repeated Send clicks from queuing duplicates.
  The service worker also deduplicates delivery IDs using IndexedDB and tags.
- Interrupted in-flight submissions become unknown, not fabricated successes
  and not automatically requeued. Expired pending submissions are skipped.
- Invalid endpoints/keys are rejected before registration. Provider 404/410
  responses automatically deactivate expired subscriptions.
- Anonymous devices use high-entropy management capabilities, hashed on the
  server. Full subscription secrets are encrypted. Opt-out is saved locally
  before server cleanup; failure is visible and can be retried.
- Renewal requires a previously enabled preference and an already granted
  native permission. It cannot override a concurrent saved local opt-out.
- Only authorized, active Admin accounts can manage or send broadcasts.
- Push endpoints are restricted to supported HTTPS browser push providers to
  prevent arbitrary server-side requests.
- Destinations allow HTTPS and safe relative website paths, never scripts/data.
- Images are private while drafts are being prepared. Verified copies are
  separate from the still-valid original client upload URL; temporary sources
  are cleaned by the worker.

### Signing-secret continuity

The existing server `SESSION_SECRET` must contain at least 32 characters and
remain stable. It protects the stored VAPID private key, subscription secrets and
receipt signatures. Changing it without migrating encrypted records makes them
unreadable. Restore the original secret or perform a controlled credential
migration; never silently generate replacement keys after a decryption failure.
Keys are not generated on every restart.

## Browser limitations and verification

HTTPS, a supported browser and native permission are required. Mobile support
depends on the browser/OS. Supported iPhone/iPad browsers require the website to
be installed and opened from the Home Screen. OS settings, battery management,
network conditions and browser policies can delay or suppress background pushes.
Some browsers ignore large notification images.

Automated checks cover API access, drafts/scheduling, capabilities, encryption,
immutable media, provider acceptance/rejection/unknown outcomes with an isolated
transport, duplicate prevention, opt-out, stale-version protection and worker
handling. A separate real storage test uploads, validates, reads and removes
fresh test assets. No automated test broadcasts to real subscribers.

Real OS delivery still must be observed on an opted-in device; unit tests and
provider acceptance are not evidence that an actual notification appeared.
