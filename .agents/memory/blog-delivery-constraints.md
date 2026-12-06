---
name: Blog delivery constraints
description: Why blog indexing requires initial HTML and why drafts must remain isolated.
---

Preserve crawler-readable article content and metadata in the initial HTTP response when changing the blog UI. Keep the existing application rather than replacing the website framework just to deliver the blog.

**Why:** The user explicitly requires working indexing, sitemaps and social-sharing metadata alongside the existing platform. Client-only metadata updates are not reliably read by social crawlers.

**How to apply:** A visual redesign must retain server-visible article content, canonical/Open Graph metadata and publication filtering. Do not turn Blog navigation into a client-only route that loses these properties.

Drafts, future schedules, inactive and unpublished articles must not become public through previews or media URLs.

**Why:** The user explicitly permits public access only to published, active blogs; sharing the same visual template is not permission to share private content.

**How to apply:** Keep preview retrieval Admin-authorized, non-indexable and separate from public analytics. Preserve this boundary when adding preview interactivity.

Do not give a script-enabled `srcdoc` preview the Admin application's origin.

**Why:** Combining script execution with same-origin access would let an injected preview script reach the privileged parent page. Supported media must not be enabled by weakening that boundary.

**How to apply:** Retain origin isolation and authorized, short-lived image reads, or use a genuinely separate preview origin. Never solve a media problem by granting both script execution and same-origin access to application-origin `srcdoc`.
