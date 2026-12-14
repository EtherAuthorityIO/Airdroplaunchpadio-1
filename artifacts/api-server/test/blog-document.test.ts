import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBlogDocument, escapeHtml } from "../src/lib/blog-document";

const base = { categories: [], origin: "https://example.test", nonce: "abc123" };
const post = (over: Record<string, unknown> = {}) => ({
  id: "p1", title: "Safety <first>", slug: "safety-first", excerpt: "Read me", authorName: "Mara Okafor", contentHtml: "<p>Hello</p>",
  status: "published", isActive: true, isFeatured: false, displayOrder: 0, categoryId: null, category: null, banner: null, socialImage: null,
  socialMediaId: null, tags: [], views: 3, version: 1, scheduledAt: null, publishedAt: "2025-01-02T00:00:00Z", createdAt: "2025-01-01T00:00:00Z",
  updatedAt: "2025-01-02T00:00:00Z", bannerTitle: "", bannerSubtitle: "", bannerAlign: "left", bannerPosition: "bottom", bannerImagePosition: "center",
  bannerTextColor: "#ffffff", bannerOverlayColor: "#0c1f22", bannerOverlayOpacity: 0.45, seoTitle: "", metaDescription: "", focusKeywords: "",
  canonicalUrl: null, ogTitle: "", ogDescription: "", media: [], ...over,
});
const article = (over: Record<string, unknown> = {}) => renderBlogDocument({ ...base, kind: "article", article: { post: post(over), related: [] } } as never);

test("escapeHtml escapes markup", () => { assert.equal(escapeHtml(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;"); });
test("published article is indexable and escapes title", () => {
  const html = article();
  assert.match(html, /index, follow/);
  assert.ok(!html.includes("Safety <first>"));
  assert.ok(!html.includes("preview-badge"));
});
test("server-rendered blog pages preserve the universal footer and newsletter consent form", () => {
  const html = article();
  assert.match(html, /aria-label="Explore"/);
  assert.match(html, /href="\/#e-voting-airdrops"/);
  assert.match(html, /href="\/discover#discovery-published-projects-status-running"/);
  assert.match(html, /href="\/panel\/project_desk">Get Listed/);
  assert.match(html, /href="\/sign-in\?panel=admin" aria-label="Temporary Admin Login">Admin Login/);
  assert.match(html, /Subscribe to receive the latest airdrop updates, new project announcements, important alerts, and platform news directly in your inbox\./);
  assert.match(html, /id="alp-newsletter-form"/);
  assert.match(html, /fetch\('\/api\/newsletter\/subscriptions'/);
  assert.match(html, /Only Trust Our Official Accounts/);
});
for (const status of ["draft", "scheduled", "unpublished"]) {
  test(`${status} article is labelled private and noindex`, () => {
    const html = article({ status });
    assert.match(html, /noindex/);
    assert.match(html, /data-testid="preview-badge"/);
    assert.match(html, new RegExp(status.toUpperCase()));
  });
}
test("inactive published article is private", () => { assert.match(article({ isActive: false }), /noindex/); });
test("private preview uses its embedded brand image without weakening origin isolation", () => {
  const html = renderBlogDocument({ ...base, kind: "article", preview: true, previewLogoDataUrl: "data:image/png;base64,dGVzdA==", article: { post: post({ status: "draft" }), related: [] } } as never);
  assert.match(html, /<img src="data:image\/png;base64,dGVzdA=="/);
  assert.match(html, /DRAFT · Not public/);
  assert.match(html, /noindex/);
});
test("an editor preview accurately distinguishes a live article from the private preview", () => {
  const html = renderBlogDocument({ ...base, kind: "article", preview: true, article: { post: post(), related: [] } } as never);
  assert.match(html, /PUBLISHED · Live article · this preview is private/);
  assert.doesNotMatch(html, /Not public/);
  assert.match(html, /noindex/);
});
test("listing notice is escaped, visible and noindex", () => {
  const html = renderBlogDocument({ ...base, kind: "listing", page: { items: [], total: 0, page: 1, pageSize: 12, featured: [], latest: [] }, notice: "Article <not> found" } as never);
  assert.match(html, /data-testid="blog-notice"[^>]*>Article &lt;not&gt; found/);
  assert.match(html, /noindex/);
});
