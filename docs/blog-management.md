# Blog management

Open **Admin Panel → Blog Management**. The public entry is **Blog** in the main website header.

## Publish an article

1. Create a category under **Categories**.
2. Choose **New post**. Add its title, author, introduction, category and URL slug.
3. Write the article using the visual editor. Its toolbar supports headings, alignment, lists, links, images with captions, supported YouTube/Vimeo videos, tables, quotations, separators, colours and undo/redo.
4. Save a draft, then upload its banner under **Banner**. The recommended size is **1200 × 600 pixels (2:1)**; PNG, JPG and WebP are accepted up to **5 MB**. Other dimensions produce guidance rather than being stretched. Choose the focal position when cropping is needed.
5. Configure banner text, position, colours and overlay. Add SEO and sharing information under **SEO & sharing**.
6. Open **Preview** to inspect the saved article at desktop, tablet and phone widths. Unsaved changes are explicitly indicated.
7. Publish immediately or choose a future publication time. Only **Published + Active** articles are public.

The publication worker checks due schedules every 30 seconds. Blog requests also publish due articles before returning results, so a reader cannot be given a stale scheduled state after its due time.

## Manage existing articles

- Search or filter the Posts list, then open an article to edit it.
- Use **Featured** and manual sequence numbers to arrange the default public listing. Lower sequence numbers take priority within each featured group.
- Public readers can choose latest-first or oldest-first sorting instead.
- Deactivate or unpublish an article to remove public access without deleting the saved article.
- Delete requires confirmation. Deleted articles and their images are no longer publicly accessible; historical view and publication evidence remains for reporting.
- Concurrent edits are version-checked. A stale save produces a conflict message instead of silently overwriting another change.
- Categories in use cannot be deleted until their articles are moved to another category.

## Analytics and indexing

Analytics reports recorded article-page requests, not verified unique people or advertising impressions. Known bots, HEAD requests, private previews and requests carrying Do Not Track or Global Privacy Control are excluded from article-view recording.

Public articles include server-rendered content and metadata. `/sitemap.xml` references the paginated public sitemap; drafts, future schedules, inactive, unpublished and deleted articles are excluded. Canonical and sharing URLs use the actual serving domain unless an Admin supplies an HTTPS canonical URL.

No sample articles or invented view counts are installed. An empty public blog means no active article has been published yet.
