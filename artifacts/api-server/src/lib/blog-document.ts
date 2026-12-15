import type { BlogArticle, BlogCategory, BlogPage } from "@workspace/api-zod";

/**
 * Server-rendered presentation for the public Airdrop Launchpad blog and the
 * private Admin preview. Pure: no I/O, no globals. Every ordinary string is
 * HTML-escaped; `article.post.contentHtml` is the ONLY value trusted as HTML
 * because it is sanitized by the server before storage/rendering.
 */
export interface BlogDocumentData {
  kind: "listing" | "article";
  page?: BlogPage;
  article?: BlogArticle;
  categories: BlogCategory[];
  search?: string;
  category?: string;
  sort?: "custom" | "latest" | "oldest";
  origin: string;
  nonce: string;
  preview?: boolean;
  /** Build-embedded official logo avoids authenticated development-host asset requests from an opaque preview. */
  previewLogoDataUrl?: string;
  /** Optional readable message (e.g. 404/400) shown as an alert in the listing; forces noindex. */
  notice?: string;
  telegramChannelUrl?: string | null;
  telegramGroupUrl?: string | null;
  officialSocialAccounts?: {
    id: string;
    platform: string;
    accountName: string;
    url: string;
    iconKey: string | null;
    iconUrl: string | null;
  }[];
}

type Post = BlogPage["items"][number];

const SITE = "Airdrop Launchpad";
const HEX = /^#[0-9a-fA-F]{6}$/;
const ALIGN = new Set(["left", "center", "right"]);
const VPOS = new Set(["top", "center", "bottom"]);
const IMGPOS = new Set(["top", "center", "bottom", "left", "right"]);

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
const e = escapeHtml;

/** JSON safe for embedding inside a <script> element. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function cleanOrigin(origin: string): string {
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

/** Accepts same-origin absolute paths or http(s) URLs. Anything else is dropped. */
function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = String(value).trim();
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return v;
  try {
    const url = new URL(v);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
function absolute(origin: string, value: string | null | undefined): string | null {
  const url = safeUrl(value);
  if (!url) return null;
  return url.startsWith("/") ? `${origin}${url}` : url;
}
function httpsOnly(value: string | null | undefined): string | null {
  const url = safeUrl(value);
  return url && url.startsWith("https://") ? url : null;
}
const pick = <T extends string>(value: unknown, allowed: Set<string>, fallback: T): T =>
  typeof value === "string" && allowed.has(value) ? (value as T) : fallback;
const color = (value: unknown, fallback: string) => (typeof value === "string" && HEX.test(value) ? value : fallback);
function opacity(value: unknown): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : 0.45;
  return Math.min(0.9, Math.max(0, n));
}
function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
function postPath(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`;
}
function fmtDate(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(d);
}
function timeTag(value: string | null | undefined): string {
  const label = fmtDate(value);
  if (!label || !value) return "";
  return `<time datetime="${e(new Date(value).toISOString())}">${e(label)}</time>`;
}
function truncate(value: string, max: number): string {
  const v = value.replace(/\s+/g, " ").trim();
  return v.length > max ? `${v.slice(0, max - 1).trimEnd()}…` : v;
}

const OBJECT_POSITION: Record<string, string> = {
  top: "center top", center: "center center", bottom: "center bottom", left: "left center", right: "right center",
};

/* ---------------------------------------------------------------- styles */
const CSS = `
:root{--ink:#17302f;--ink-2:#12282a;--deep:#0c1f22;--teal:#367069;--teal-2:#2c5f59;--mist:#9fd0c4;--signal:#ced14e;--signal-ink:#17302f;--paper:#f4f7f3;--card:#fbfcfa;--line:#dbe5e0;--line-2:#c9d8d2;--text:#1f2e31;--muted:#5c6e70;--soft:#e8efeb;--radius:18px;
--display:'Instrument Sans','Plus Jakarta Sans',system-ui,sans-serif;--sans:'Plus Jakarta Sans',system-ui,sans-serif;--mono:'JetBrains Mono',ui-monospace,monospace}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;background:var(--paper);color:var(--text);font:16px/1.65 var(--sans);-webkit-font-smoothing:antialiased}
a{color:inherit}img{max-width:100%;display:block}
.wrap{max-width:1200px;margin:0 auto;padding:0 20px}
@media(min-width:640px){.wrap{padding:0 32px}}
.skip{position:absolute;left:-999px;top:8px;background:var(--signal);color:var(--signal-ink);padding:10px 14px;border-radius:10px;font-weight:700;z-index:99}.skip:focus{left:12px}
:focus-visible{outline:2px solid var(--teal);outline-offset:3px;border-radius:6px}
.eyebrow{font:600 10px/1.2 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:var(--teal)}
.display{font-family:var(--display);letter-spacing:-.035em;line-height:1.05;font-weight:700}

/* header */
.top{position:sticky;top:0;z-index:40;background:rgba(244,247,243,.88);backdrop-filter:saturate(1.2) blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:64px}
.brand img{width:176px;height:auto;min-width:120px}
.nav{display:none;gap:2px}.nav a{position:relative;padding:8px 12px;border-radius:10px;font-size:13px;font-weight:600;text-decoration:none;color:rgba(31,46,49,.8)}
.nav a:hover{color:var(--teal)}.nav a[aria-current=page]{color:var(--ink)}
.nav a[aria-current=page]::after{content:'';position:absolute;left:12px;right:12px;bottom:3px;height:2px;border-radius:2px;background:var(--signal)}
.actions{display:flex;align-items:center;gap:8px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 16px;border-radius:12px;font-size:13px;font-weight:700;text-decoration:none;border:1px solid transparent;cursor:pointer;font-family:inherit;transition:transform .18s ease,background .18s ease,border-color .18s ease}
.btn:active{transform:scale(.97)}
.btn-primary{background:var(--teal);color:#f3f8f5}.btn-primary:hover{background:var(--ink)}
.btn-ghost{border-color:var(--line-2);background:var(--card);color:var(--text)}.btn-ghost:hover{border-color:var(--teal)}
.btn-signal{background:var(--signal);color:var(--signal-ink)}.btn-signal:hover{transform:translateY(-1px)}
.hide-sm{display:none}
.menu{position:relative}.menu summary{list-style:none;display:grid;place-items:center;width:40px;height:40px;border-radius:12px;border:1px solid var(--line-2);background:var(--card);cursor:pointer}
.menu summary::-webkit-details-marker{display:none}
.menu-panel{position:absolute;right:0;top:48px;width:min(86vw,300px);background:var(--card);border:1px solid var(--line);border-radius:16px;padding:8px;box-shadow:0 30px 60px -30px rgba(23,48,47,.45);animation:rise .22s ease both}
.menu-panel a{display:flex;justify-content:space-between;min-height:44px;align-items:center;padding:0 12px;border-radius:10px;font-weight:600;font-size:14px;text-decoration:none}
.menu-panel a:hover{background:var(--soft)}
@media(min-width:640px){.hide-sm{display:inline-flex}}
@media(min-width:1024px){.nav{display:flex}.menu{display:none}}

/* listing hero */
.masthead{position:relative;overflow:hidden;margin:16px 0 0;background:linear-gradient(160deg,var(--ink) 0%,var(--ink-2) 50%,var(--deep) 100%);color:#eef3e4}
@media(min-width:640px){.masthead{margin:16px 16px 0;border-radius:32px}}
.masthead::before{content:'';position:absolute;inset:0;background:radial-gradient(40rem 22rem at 90% 0%,rgba(97,169,189,.22),transparent 65%),radial-gradient(28rem 20rem at 0% 100%,rgba(206,209,78,.14),transparent 70%);pointer-events:none}
.masthead::after{content:'';position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(206,225,214,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(206,225,214,.05) 1px,transparent 1px);background-size:48px 48px;mask-image:radial-gradient(ellipse 80% 75% at 60% 35%,#000 25%,transparent 85%)}
.masthead .wrap{position:relative;z-index:1;padding-top:52px;padding-bottom:44px;display:grid;gap:28px}
@media(min-width:900px){.masthead .wrap{grid-template-columns:1.2fr .8fr;align-items:end;padding-top:72px;padding-bottom:56px}}
.masthead h1{margin:14px 0 0;font-size:clamp(2.4rem,6vw,4.4rem)}
.masthead h1 span{color:var(--signal)}
.masthead p.lede{margin:16px 0 0;max-width:36rem;color:#c9dbd5;font-size:15px}
.pill{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.05);font:600 10px/1 var(--mono);letter-spacing:.18em;text-transform:uppercase;color:#d9dc7a}
.note{border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);border-radius:18px;padding:18px;font-size:13px;color:#c9dbd5}
.note strong{display:block;color:#eef3e4;font-family:var(--display);font-size:15px;margin-bottom:4px}

/* filters */
.filters{margin-top:-1px;padding:22px 0;border-bottom:1px solid var(--line)}
.filter-form{display:grid;gap:10px}
@media(min-width:860px){.filter-form{grid-template-columns:1fr 210px 170px auto}}
.field{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;color:var(--muted)}
.input{width:100%;min-height:44px;border-radius:12px;border:1px solid var(--line-2);background:var(--card);padding:0 14px;font:500 14px var(--sans);color:var(--text)}
.input:focus{outline:2px solid var(--teal);outline-offset:1px}
.chips{display:flex;gap:8px;overflow-x:auto;margin-top:14px;padding-bottom:4px;scrollbar-width:thin}
.chip{flex:0 0 auto;display:inline-flex;align-items:center;min-height:34px;padding:0 14px;border-radius:999px;border:1px solid var(--line-2);background:var(--card);font-size:12px;font-weight:600;text-decoration:none;color:var(--muted);transition:border-color .18s,color .18s}
.chip:hover{border-color:var(--teal);color:var(--teal)}
.chip[aria-current=true]{background:var(--ink);border-color:var(--ink);color:#eef3e4}

/* sections */
.section{padding:44px 0}
.section-head{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:12px;margin-bottom:22px}
.section-head h2{margin:8px 0 0;font-size:clamp(1.6rem,3vw,2.2rem)}
.count{font:500 11px var(--mono);color:var(--muted)}

/* cards */
.card{position:relative;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;transition:transform .25s cubic-bezier(.2,.7,.2,1),border-color .25s,box-shadow .25s}
.card:hover{transform:translateY(-4px);border-color:rgba(54,112,105,.4);box-shadow:0 24px 44px -32px rgba(23,48,47,.55)}
.card:focus-within{border-color:var(--teal)}
.media{position:relative;aspect-ratio:2/1;background:linear-gradient(135deg,var(--ink),var(--teal-2));overflow:hidden}
.media img{width:100%;height:100%;object-fit:cover;transition:transform .5s cubic-bezier(.2,.7,.2,1)}
.card:hover .media img{transform:scale(1.035)}
.media-empty{position:absolute;inset:0;display:grid;place-items:center;color:rgba(238,243,228,.5);font:600 10px var(--mono);letter-spacing:.2em;text-transform:uppercase}
.media-empty::before{content:'';position:absolute;inset:0;background-image:linear-gradient(rgba(206,225,214,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(206,225,214,.07) 1px,transparent 1px);background-size:32px 32px}
.body{display:flex;flex:1;flex-direction:column;padding:18px 18px 20px}
.meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font:500 11px var(--mono);color:var(--muted)}
.meta .dot{width:3px;height:3px;border-radius:50%;background:var(--line-2)}
.cat{display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;background:rgba(206,209,78,.22);color:#4a4c0d;font:600 10px var(--mono);letter-spacing:.06em;text-transform:uppercase;text-decoration:none}
.card h3{margin:12px 0 0;font-family:var(--display);font-size:19px;line-height:1.22;letter-spacing:-.02em}
.card h3 a{text-decoration:none}
.card h3 a::after{content:'';position:absolute;inset:0;z-index:1}
.card p.excerpt{margin:8px 0 0;flex:1;font-size:14px;color:var(--muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.card-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;padding-top:14px;border-top:1px dashed var(--line)}
.author{font-size:12px;font-weight:600}
.more{position:relative;z-index:2;display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:700;color:var(--teal);text-decoration:none}
.more:hover{text-decoration:underline;text-underline-offset:4px}
.cat{position:relative;z-index:2}
.grid{display:grid;gap:18px}
@media(min-width:640px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(min-width:1024px){.grid{grid-template-columns:repeat(3,minmax(0,1fr))}}

/* featured */
.feature{display:grid;gap:18px}
@media(min-width:960px){.feature{grid-template-columns:1.55fr 1fr}}
.card.lead .media{aspect-ratio:2/1}
.card.lead h3{font-size:clamp(1.5rem,2.6vw,2.1rem)}
.card.lead .body{padding:24px}
.stack{display:grid;gap:14px;align-content:start}
.card.row{flex-direction:row}
.card.row .media{flex:0 0 38%;aspect-ratio:auto;min-height:118px}
.card.row .body{padding:14px 16px}
.card.row h3{font-size:16px;margin-top:8px}
.card.row p.excerpt{-webkit-line-clamp:2;font-size:13px}
.card.row .card-foot{display:none}
.badge-feature{position:absolute;left:14px;top:14px;z-index:2;padding:5px 10px;border-radius:999px;background:var(--signal);color:var(--signal-ink);font:700 10px var(--mono);letter-spacing:.12em;text-transform:uppercase}

/* latest rail */
.rail{display:grid;gap:0;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);overflow:hidden}
@media(min-width:860px){.rail{grid-template-columns:repeat(4,minmax(0,1fr))}}
.rail a{position:relative;display:block;padding:18px;text-decoration:none;border-bottom:1px solid var(--line);transition:background .2s}
@media(min-width:860px){.rail a{border-bottom:0;border-right:1px solid var(--line)}.rail a:last-child{border-right:0}}
.rail a:hover{background:var(--soft)}
.rail .n{font:600 11px var(--mono);color:var(--teal)}
.rail h3{margin:8px 0 6px;font-family:var(--display);font-size:16px;line-height:1.25;letter-spacing:-.015em}

/* pagination */
.pager{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;margin-top:32px}
.pager a,.pager span{display:inline-grid;place-items:center;min-width:42px;min-height:42px;padding:0 12px;border-radius:12px;border:1px solid var(--line-2);background:var(--card);font:600 13px var(--mono);text-decoration:none}
.pager a:hover{border-color:var(--teal);color:var(--teal)}
.pager [aria-current=page]{background:var(--ink);border-color:var(--ink);color:#eef3e4}
.pager .gap{border:0;background:none;min-width:20px}
.pager .disabled{opacity:.4}

/* empty */
.empty{position:relative;overflow:hidden;border:1px dashed var(--line-2);border-radius:24px;background:var(--card);padding:40px 24px;text-align:center}
.empty .glyph{display:grid;place-items:center;width:64px;height:64px;margin:0 auto;border-radius:20px;background:rgba(54,112,105,.1);color:var(--teal)}
.empty h2{margin:18px 0 0;font-size:clamp(1.5rem,3vw,2rem)}
.empty p{max-width:34rem;margin:10px auto 0;color:var(--muted);font-size:14px}
.empty .row{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:22px}
.empty ul{display:grid;gap:10px;max-width:42rem;margin:26px auto 0;padding:0;list-style:none;text-align:left}
@media(min-width:720px){.empty ul{grid-template-columns:repeat(3,1fr)}}
.empty li{border:1px solid var(--line);border-radius:14px;padding:12px 14px;font-size:12px;color:var(--muted);background:var(--paper)}
.empty li b{display:block;color:var(--text);font-family:var(--display);font-size:14px;margin-bottom:2px}

/* article hero */
.hero{position:relative;overflow:hidden;min-height:clamp(320px,52vw,560px);display:flex;color:#fff;background:linear-gradient(150deg,var(--ink),var(--deep))}
@media(min-width:640px){.hero{margin:16px 16px 0;border-radius:32px}}
.hero img.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hero .veil{position:absolute;inset:0}
.hero .inner{position:relative;z-index:1;display:flex;width:100%;flex-direction:column;padding:32px 20px}
@media(min-width:640px){.hero .inner{padding:48px}}
.hero .inner.v-top{justify-content:flex-start}.hero .inner.v-center{justify-content:center}.hero .inner.v-bottom{justify-content:flex-end}
.hero .inner.a-left{align-items:flex-start;text-align:left}.hero .inner.a-center{align-items:center;text-align:center}.hero .inner.a-right{align-items:flex-end;text-align:right}
.hero .copy{max-width:46rem}
.hero .ttl{margin:14px 0 0;font-size:clamp(2rem,5vw,3.6rem);text-wrap:balance}
.hero .sub{margin:14px 0 0;font-size:clamp(15px,1.6vw,18px);opacity:.9;text-wrap:pretty}
.hero .cat{background:rgba(206,209,78,.92);color:var(--signal-ink)}
.back{display:inline-flex;align-items:center;gap:6px;margin:22px 0 0;font-size:13px;font-weight:700;color:var(--teal);text-decoration:none}
.back:hover{text-decoration:underline;text-underline-offset:4px}

.article-grid{display:grid;gap:36px;padding:28px 0 56px}
.article-grid>*{min-width:0}
@media(min-width:1024px){.article-grid{grid-template-columns:minmax(0,1fr) 280px;gap:56px}}
.byline{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding-bottom:22px;border-bottom:1px solid var(--line)}
.avatar{display:grid;place-items:center;width:44px;height:44px;border-radius:14px;background:var(--ink);color:var(--signal);font:700 15px var(--display)}
.byline .who b{display:block;font-size:14px}.byline .who span{font:500 11px var(--mono);color:var(--muted)}
.article-title{margin:22px 0 0;font-size:clamp(1.9rem,4vw,2.8rem)}
.intro{margin:14px 0 0;font-size:18px;line-height:1.6;color:var(--muted)}

/* prose */
.prose{margin-top:28px;font-size:17.5px;line-height:1.78;color:#25373a;max-width:72ch;overflow-wrap:anywhere}
.prose>*:first-child{margin-top:0}
.prose h1,.prose h2,.prose h3{font-family:var(--display);color:var(--text);letter-spacing:-.025em;line-height:1.2;scroll-margin-top:84px}
.prose h1{font-size:2rem;margin:2.2em 0 .6em}.prose h2{font-size:1.6rem;margin:2em 0 .55em}.prose h3{font-size:1.25rem;margin:1.7em 0 .5em}
.prose p{margin:0 0 1.15em}
.prose a{color:var(--teal);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
.prose a:hover{color:var(--ink);text-decoration-color:var(--signal);text-decoration-thickness:2px}
.prose ul,.prose ol{margin:0 0 1.2em;padding-left:1.4em}.prose li{margin:.35em 0}.prose li::marker{color:var(--teal)}
.prose blockquote{margin:1.6em 0;padding:4px 0 4px 20px;border-left:3px solid var(--signal);font-family:var(--display);font-size:1.2em;line-height:1.5;color:var(--text)}
.prose hr{border:0;height:1px;margin:2.4em 0;background:linear-gradient(90deg,transparent,var(--line-2),transparent)}
.prose img{height:auto;border-radius:14px;margin:0 auto}
.prose figure{margin:2em 0}
.prose figcaption{margin-top:10px;font-size:13px;line-height:1.5;color:var(--muted);text-align:center}
.prose iframe{display:block;width:100%;max-width:100%;height:auto;aspect-ratio:16/9;border:0;border-radius:14px;margin:1.8em 0;background:var(--ink)}
.prose .video-embed iframe{margin:0}.prose .video-embed{margin:1.8em 0}
.prose table{width:100%;border-collapse:collapse;margin:1.6em 0;font-size:15px;display:block;overflow-x:auto}
.prose th,.prose td{border:1px solid var(--line);padding:10px 12px;text-align:left;vertical-align:top;min-width:120px}
.prose th{background:var(--soft);font-weight:700}
.prose code{font-family:var(--mono);font-size:.88em;background:var(--soft);padding:2px 6px;border-radius:6px}
.prose pre{overflow-x:auto;background:var(--ink);color:#e8efe9;padding:16px;border-radius:14px}
.prose pre code{background:none;padding:0}
.tags{display:flex;flex-wrap:wrap;gap:8px;margin-top:32px}
.tag{padding:5px 11px;border-radius:999px;border:1px solid var(--line-2);font:500 11px var(--mono);color:var(--muted)}

aside.side{display:grid;gap:16px;align-content:start}
@media(min-width:1024px){aside.side{position:sticky;top:88px}}
.panel{border:1px solid var(--line);border-radius:var(--radius);background:var(--card);padding:18px}
.panel h2{margin:0 0 12px;font:600 10px var(--mono);letter-spacing:.16em;text-transform:uppercase;color:var(--teal)}
dl.facts{display:grid;grid-template-columns:auto 1fr;gap:8px 14px;margin:0;font-size:13px}
dl.facts dt{color:var(--muted)}dl.facts dd{margin:0;text-align:right;font-weight:600}
.share{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.share a,.share button{display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;border-radius:12px;border:1px solid var(--line-2);background:var(--paper);font:600 12px var(--sans);color:var(--text);text-decoration:none;cursor:pointer;transition:border-color .18s,background .18s}
.share a:hover,.share button:hover{border-color:var(--teal);background:var(--card)}
.share button{grid-column:1/-1;background:var(--ink);border-color:var(--ink);color:#eef3e4}
.share button:hover{background:var(--teal);border-color:var(--teal)}
.share button[data-state=done]{background:var(--signal);border-color:var(--signal);color:var(--signal-ink)}
.copy-status{min-height:18px;margin:8px 0 0;font-size:12px;color:var(--teal)}
.disclaimer{font-size:12px;line-height:1.6;color:var(--muted)}

.pn{display:grid;gap:12px;margin-top:40px}
@media(min-width:720px){.pn{grid-template-columns:1fr 1fr}}
.pn a{display:block;padding:18px;border:1px solid var(--line);border-radius:var(--radius);background:var(--card);text-decoration:none;transition:border-color .2s,transform .2s}
.pn a:hover{border-color:var(--teal);transform:translateY(-2px)}
.pn .next{text-align:right}
.pn small{font:600 10px var(--mono);letter-spacing:.14em;text-transform:uppercase;color:var(--teal)}
.pn b{display:block;margin-top:6px;font-family:var(--display);font-size:16px;line-height:1.3}

.preview-flag{position:sticky;top:0;z-index:60;display:flex;align-items:center;justify-content:center;gap:10px;padding:9px 16px;background:repeating-linear-gradient(-45deg,var(--signal) 0 14px,#c4c745 14px 28px);color:var(--signal-ink);font:700 11px var(--mono);letter-spacing:.16em;text-transform:uppercase}
.blog-notice{margin:22px 0 0;padding:14px 18px;border:1px solid #ecc3c7;border-left:4px solid #b63545;border-radius:12px;background:#fff5f5;color:#7d1f2c;font-weight:600;line-height:1.5}
.preview-flag span{background:var(--signal-ink);color:var(--signal);padding:3px 8px;border-radius:6px}

footer.foot{margin-top:24px;border-top:1px solid var(--line);padding:28px 0 40px;font-size:12px;color:var(--muted)}
footer.foot .wrap{display:grid;gap:24px}
footer.foot a{color:var(--teal);font-weight:600;text-decoration:none}
footer.foot .foot-grid{display:grid;gap:24px}
footer.foot .foot-grid h2,footer.foot .foot-grid h3{margin:0 0 10px;color:var(--text);font-size:12px;letter-spacing:.12em;text-transform:uppercase}
footer.foot .foot-links{display:grid;gap:8px}
footer.foot .foot-links button{width:fit-content;padding:0;border:0;background:transparent;color:var(--teal);font:600 12px var(--sans);text-align:left;cursor:pointer}
footer.foot .foot-newsletter{padding:16px;border:1px solid var(--line);border-radius:16px;background:var(--soft)}
footer.foot .foot-newsletter p{margin:0 0 12px}
footer.foot .foot-newsletter input[type=email]{width:100%;min-height:42px;padding:8px 12px;border:1px solid var(--line-2);border-radius:9px;font:inherit}
footer.foot .foot-newsletter label{display:flex;gap:8px;margin:10px 0;font-size:11px}
footer.foot .foot-newsletter button{min-height:38px;padding:0 14px;border:0;border-radius:9px;background:var(--teal);color:white;font:600 12px var(--sans);cursor:pointer}
footer.foot .foot-newsletter button:disabled{opacity:.6}
footer.foot .foot-status{min-height:1.5em;margin-top:8px}
@media(min-width:860px){footer.foot .foot-grid{grid-template-columns:1.1fr .85fr .8fr 1.3fr}}
.official{border:1px solid var(--line);border-radius:16px;padding:18px;background:var(--card)}.official h2{margin:0;font:700 20px var(--display);color:var(--text)}.official p{margin:6px 0 0;max-width:65ch}.official-list{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px}.official-account{display:inline-flex;align-items:center;gap:9px;min-height:42px;border:1px solid var(--line);border-radius:12px;padding:7px 12px;background:var(--paper)}.official-account img,.official-icon{width:26px;height:26px;display:grid;place-items:center;border-radius:8px;background:var(--soft);object-fit:cover;font:700 10px var(--mono);color:var(--ink)}.official-links{display:flex;flex-wrap:wrap;gap:12px}
@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.rise{animation:rise .6s cubic-bezier(.2,.7,.2,1) both}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
@media print{.top,.filters,aside.side,.pn,.preview-flag,footer.foot{display:none}}
`;

const ICON = {
  arrow: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  back: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>`,
  menu: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>`,
  link: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>`,
  book: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z"/><path d="M8 7h7M8 11h5"/></svg>`,
};

/* ---------------------------------------------------------- page chrome */
function header(data: BlogDocumentData): string {
  const logo = data.preview && data.previewLogoDataUrl ? data.previewLogoDataUrl : "/brand/logo-full-colour.png";
  const channel = httpsOnly(data.telegramChannelUrl);
  const group = httpsOnly(data.telegramGroupUrl);
  const links: [string, string, boolean][] = [
    ["/", "Home", false],
    ["/discover", "Discover airdrops", false],
    ["/calendar", "Airdrop Calendar", false],
    ["/blog", "Blog", true],
  ];
  const tg = [channel ? `<a href="${e(channel)}" target="_blank" rel="noopener noreferrer">Telegram channel <span aria-hidden="true">↗</span></a>` : "", group ? `<a href="${e(group)}" target="_blank" rel="noopener noreferrer">Telegram group <span aria-hidden="true">↗</span></a>` : ""].join("");
  const nav = links.map(([href, label, current]) => `<a href="${href}"${current ? ' aria-current="page"' : ""}>${e(label)}</a>`).join("");
  return `<header class="top"><div class="wrap">
<a class="brand" href="/" aria-label="${SITE} home"><img src="${e(logo)}" alt="${SITE}" width="224" height="56"></a>
<nav class="nav" aria-label="Main navigation">${nav}${tg ? `<details style="position:relative"><summary style="cursor:pointer">Telegram</summary><div class="menu-panel">${tg}</div></details>` : ""}</nav>
<div class="actions"><a class="btn btn-ghost hide-sm" href="/login">Log in</a><a class="btn btn-primary hide-sm" href="/sign-up?panel=user">Register</a>
<details class="menu"><summary aria-label="Open menu">${ICON.menu}</summary><div class="menu-panel" role="navigation" aria-label="Mobile navigation">${links.map(([href, label, current]) => `<a href="${href}"${current ? ' aria-current="page"' : ""}>${e(label)}<span aria-hidden="true">→</span></a>`).join("")}${tg}<a href="/login">Log in<span aria-hidden="true">→</span></a><a href="/sign-up?panel=user">Register<span aria-hidden="true">→</span></a></div></details>
</div></div></header>`;
}

function officialMark(account: NonNullable<BlogDocumentData["officialSocialAccounts"]>[number]): string {
  if (account.iconUrl && account.iconUrl.startsWith("https://")) return `<img src="${e(account.iconUrl)}" alt="" loading="lazy">`;
  const symbols: Record<string, string> = { x: "𝕏", telegram: "TG", discord: "D", instagram: "IG", facebook: "f", youtube: "▶", medium: "M", linkedin: "in", globe: "◎", link: "↗", send: "➤" };
  const key = (account.iconKey || account.platform).toLowerCase();
  return `<span class="official-icon" aria-hidden="true">${e(symbols[key] ?? "◎")}</span>`;
}
function footer(data: BlogDocumentData): string {
  const accounts = (data.officialSocialAccounts ?? []).map((account) =>
    `<a class="official-account" href="${e(account.url)}" target="_blank" rel="noopener noreferrer" aria-label="${e(account.accountName)} (opens in a new tab)">${officialMark(account)}<span>${e(account.accountName)}</span></a>`,
  ).join("");
  const explore = [
    ["Home", "/"], ["E-Voting Airdrops", "/community-voting"],
    ["Upcoming Airdrops", "/discover#discovery-published-projects-status-upcoming"],
    ["Running Airdrops", "/discover#discovery-published-projects-status-running"],
    ["Inactive Airdrops", "/discover#discovery-published-projects-status-inactive"],
    ["Completed Airdrops", "/discover#discovery-published-projects-status-completed"],
    ["Airdrop Calendar", "/calendar"], ["Blog", "/blog"], ["FAQ", "/#faq"],
  ].map(([label, href]) => `<a href="${href}">${label}</a>`).join("");
  return `<footer class="foot"><div class="wrap"><div class="foot-grid">
    <section><a class="brand" href="/" aria-label="Airdrop Launchpad home"><img src="/brand/logo-full-colour.png" alt="Airdrop Launchpad" loading="lazy" width="176" height="48"></a><p>By the Crypto Community, For the Crypto Community.</p><p>Campaign details are shown as configured and reviewed; funding status is not a guarantee of future availability.</p></section>
    <nav aria-label="Explore"><h2>Explore</h2><div class="foot-links">${explore}<button type="button" data-open-browser-alerts>Airdrop Alert</button><a href="/support?mode=query">Contact Us</a></div></nav>
    <nav aria-label="For Project Owners and support"><h2>For Project Owners</h2><div class="foot-links"><a href="/panel/project_desk">Get Listed</a><a href="/stay-safe">Stay Safe</a><a href="/support?mode=chat">Live chat</a><a href="/support?mode=query">Submit a query</a>${data.telegramChannelUrl ? `<a href="${e(data.telegramChannelUrl)}" target="_blank" rel="noopener noreferrer">Telegram Channel</a>` : ""}${data.telegramGroupUrl ? `<a href="${e(data.telegramGroupUrl)}" target="_blank" rel="noopener noreferrer">Telegram Group</a>` : ""}</div></nav>
    <section class="foot-newsletter"><h2>Subscribe to Our Newsletter</h2><p>Subscribe to receive the latest airdrop updates, new project announcements, important alerts, and platform news directly in your inbox.</p><form id="alp-newsletter-form"><label for="alp-newsletter-email" style="display:block">Email address</label><input id="alp-newsletter-email" type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"><label><input type="checkbox" name="consent" value="yes" required> I agree to receive Airdrop Launchpad newsletter emails. I can unsubscribe at any time.</label><button type="submit">Subscribe</button><p class="foot-status" id="alp-newsletter-status" role="status" aria-live="polite"></p></form></section>
  </div><section class="official" aria-labelledby="official-accounts-title"><h2 id="official-accounts-title">Only Trust Our Official Accounts</h2><p>Check this list before following links or responding to messages claiming to represent Airdrop Launchpad.</p>${accounts ? `<div class="official-list">${accounts}</div>` : `<p>No official accounts are published right now. Verify links here before following a new channel.</p>`}</section><div class="official-links"><span>© ${new Date().getUTCFullYear()} ${SITE}. Editorial guidance only — campaign details come from each project and no reward is guaranteed.</span><span><a href="/blog">All articles</a></span></div></div></footer>`;
}

interface Meta {
  title: string;
  description: string;
  canonical: string;
  image: string | null;
  type: "website" | "article";
  noindex: boolean;
  jsonLd: unknown;
  ogTitle?: string;
  ogDescription?: string;
  extra?: string;
}

function documentShell(data: BlogDocumentData, meta: Meta, body: string, script: string): string {
  const n = e(data.nonce);
  const img = meta.image ? e(meta.image) : "";
  const ogTitle = meta.ogTitle || meta.title;
  const ogDesc = meta.ogDescription || meta.description;
  const previewPost = data.kind === "article" ? data.article?.post : null;
  const previewStatus = previewPost ? `${String(previewPost.status).toUpperCase()} · ` : "";
  const previewVisibility = previewPost?.status === "published" && previewPost.isActive ? "Live article · this preview is private" : "Not public";
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${e(meta.title)}</title>
<meta name="description" content="${e(meta.description)}">
<meta name="robots" content="${meta.noindex ? "noindex, nofollow, noarchive" : "index, follow, max-image-preview:large"}">
<link rel="canonical" href="${e(meta.canonical)}">
<meta name="theme-color" content="#17302f">
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png"><link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<meta property="og:site_name" content="${SITE}"><meta property="og:type" content="${meta.type}"><meta property="og:title" content="${e(ogTitle)}"><meta property="og:description" content="${e(ogDesc)}"><meta property="og:url" content="${e(meta.canonical)}">${img ? `<meta property="og:image" content="${img}">` : ""}
<meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${e(ogTitle)}"><meta name="twitter:description" content="${e(ogDesc)}">${img ? `<meta name="twitter:image" content="${img}">` : ""}
${meta.extra ?? ""}
${!data.preview ? `<link rel="manifest" href="/manifest.webmanifest">` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap">
<style nonce="${n}">${CSS}</style>
<script type="application/ld+json" nonce="${n}">${safeJson(meta.jsonLd)}</script>
</head><body>
<a class="skip" href="#main">Skip to content</a>
${data.preview ? `<div class="preview-flag" role="status" data-testid="preview-badge"><span>Private preview</span>${e(previewStatus)}${previewVisibility} · preview not indexed · saved version only</div>` : ""}
${header(data)}
${body}
${footer(data)}
${!data.preview ? `<script type="module" src="${process.env.APP_ENV === "production" ? "/browser-push.js" : "/src/browser-push-entry.ts"}"></script>` : ""}
${!data.preview ? `<script nonce="${n}">(function(){var form=document.getElementById('alp-newsletter-form'),status=document.getElementById('alp-newsletter-status');if(form&&status){form.addEventListener('submit',async function(event){event.preventDefault();var button=form.querySelector('button[type=submit]'),email=form.elements.email.value.trim().toLowerCase(),consent=form.elements.consent.checked;if(!consent){status.textContent='Please confirm your consent to subscribe.';return;}button.disabled=true;status.textContent='Submitting your request…';try{var response=await fetch('/api/newsletter/subscriptions',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email,consent:true})});var body=await response.json().catch(function(){return null;});if(!response.ok)throw new Error(body&&body.error&&body.error.message||'The request could not be submitted. Please try again.');status.textContent=body&&body.message||'Request received. Check your inbox for a confirmation email.';form.reset();}catch(error){status.textContent=error instanceof Error?error.message:'The request could not be submitted. Please try again.';}finally{button.disabled=false;}});}document.querySelectorAll('[data-open-browser-alerts]').forEach(function(control){control.addEventListener('click',function(event){event.preventDefault();window.dispatchEvent(new Event('airdrop-launchpad:open-browser-alerts'));});});})();</script>` : ""}
${!data.preview && !data.notice ? `<script nonce="${n}">(function(){var busy=false,last=0;function visit(){if(document.visibilityState!=='visible'||busy||Date.now()-last<10000)return;busy=true;last=Date.now();fetch('/api/analytics/visit',{method:'POST',credentials:'include',keepalive:true}).catch(function(){}).finally(function(){busy=false;});}visit();document.addEventListener('visibilitychange',visit);setInterval(visit,60000);})();</script>` : ""}
${script ? `<script nonce="${n}">${script}</script>` : ""}
 ${!data.preview && !data.notice ? `<iframe id="alp-community-popups" title="Community activity notifications" src="/community?popup=1" style="position:fixed;right:0;bottom:0;width:min(100vw,380px);height:0;border:0;background:transparent;z-index:100" scrolling="no"></iframe><script nonce="${n}">
(function(){
  var frame=document.getElementById('alp-community-popups');
  var mobile=window.matchMedia('(max-width: 640px)');
  function place(){var inFlow=mobile.matches;frame.style.position=inFlow?'static':'fixed';frame.style.right=inFlow?'auto':'0';frame.style.bottom=inFlow?'auto':'0';frame.style.width=inFlow?'100%':'min(100vw,380px)';frame.style.margin=inFlow?'1rem auto 0':'0';}
  place();
  window.addEventListener('resize',place,{passive:true});
  window.addEventListener('message',function(event){if(event.origin!==location.origin||event.source!==frame.contentWindow||!event.data||event.data.type!=='airdrop-community-popup')return;var h=event.data.height;if(typeof h==='number'&&Number.isFinite(h))frame.style.height=Math.max(0,Math.min(220,h))+'px';});
})();</script>` : ""}
</body></html>`;
}

/* ---------------------------------------------------------------- cards */
function mediaBlock(post: Post, eager = false): string {
  const src = safeUrl(post.banner?.url);
  const pos = OBJECT_POSITION[pick(post.bannerImagePosition, IMGPOS, "center")];
  return `<div class="media">${src ? `<img src="${e(src)}" alt="" loading="${eager ? "eager" : "lazy"}" decoding="async" width="${Number(post.banner?.width) || 1200}" height="${Number(post.banner?.height) || 600}" style="object-position:${pos}">` : `<span class="media-empty" aria-hidden="true">Airdrop Launchpad</span>`}</div>`;
}
function categoryChip(post: Post): string {
  if (!post.category) return "";
  return `<a class="cat" href="/blog?category=${encodeURIComponent(post.category.slug)}">${e(post.category.name)}</a>`;
}
function card(post: Post, variant: "grid" | "lead" | "row" = "grid", featuredBadge = false): string {
  const href = postPath(post.slug);
  const date = timeTag(post.publishedAt ?? post.updatedAt);
  return `<article class="card ${variant === "grid" ? "" : variant}" data-post="${e(post.slug)}">
${featuredBadge ? `<span class="badge-feature">Featured</span>` : ""}${mediaBlock(post, variant === "lead")}
<div class="body"><div class="meta">${categoryChip(post)}${date ? `<span>${date}</span>` : ""}</div>
<h3><a href="${href}">${e(post.title)}</a></h3>
${post.excerpt ? `<p class="excerpt">${e(post.excerpt)}</p>` : ""}
<div class="card-foot"><span class="author">By ${e(post.authorName)}</span><a class="more" href="${href}" aria-label="Read more: ${e(post.title)}">Read more ${ICON.arrow}</a></div>
</div></article>`;
}

/* -------------------------------------------------------------- listing */
function listingHref(data: BlogDocumentData, overrides: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  const merged: Record<string, string | number | undefined> = { search: data.search, category: data.category, sort: data.sort && data.sort !== "custom" ? data.sort : undefined, ...overrides };
  for (const [key, value] of Object.entries(merged)) {
    if (value === undefined || value === "" || (key === "page" && Number(value) <= 1)) continue;
    params.set(key, String(value));
  }
  const q = params.toString();
  return q ? `/blog?${q}` : "/blog";
}

function pagination(data: BlogDocumentData, page: BlogPage): string {
  const pages = Math.max(1, Math.ceil(page.total / Math.max(1, page.pageSize)));
  if (pages <= 1) return "";
  const current = Math.min(Math.max(1, page.page), pages);
  const set = new Set<number>([1, pages, current - 1, current, current + 1].filter((n) => n >= 1 && n <= pages));
  const nums = [...set].sort((a, b) => a - b);
  let out = "";
  let prev = 0;
  for (const n of nums) {
    if (n - prev > 1) out += `<span class="gap" aria-hidden="true">…</span>`;
    out += n === current ? `<span aria-current="page">${n}</span>` : `<a href="${e(listingHref(data, { page: n }))}" aria-label="Page ${n}">${n}</a>`;
    prev = n;
  }
  const prevLink = current > 1 ? `<a href="${e(listingHref(data, { page: current - 1 }))}" rel="prev">← Newer</a>` : `<span class="disabled" aria-hidden="true">← Newer</span>`;
  const nextLink = current < pages ? `<a href="${e(listingHref(data, { page: current + 1 }))}" rel="next">Older →</a>` : `<span class="disabled" aria-hidden="true">Older →</span>`;
  return `<nav class="pager" aria-label="Blog pagination">${prevLink}${out}${nextLink}</nav>`;
}

function emptyState(data: BlogDocumentData, filtered: boolean): string {
  const channel = httpsOnly(data.telegramChannelUrl) ?? httpsOnly(data.telegramGroupUrl);
  if (filtered) {
    return `<div class="empty rise" data-testid="blog-empty-filtered"><div class="glyph">${ICON.book}</div><h2 class="display">No articles match these filters.</h2><p>Try a broader keyword, another category, or clear the filters to see every published guide.</p><div class="row"><a class="btn btn-primary" href="/blog">Clear filters</a></div></div>`;
  }
  return `<div class="empty rise" data-testid="blog-empty"><div class="glyph">${ICON.book}</div><h2 class="display">The first field notes are on their way.</h2>
<p>Our editors publish guides here only after reviewing them. Nothing is posted to fill space — until the first article is ready, the live campaign data is the best place to start.</p>
<div class="row"><a class="btn btn-primary" href="/discover">Discover airdrops ${ICON.arrow}</a><a class="btn btn-ghost" href="/calendar">Open the calendar</a>${channel ? `<a class="btn btn-ghost" href="${e(channel)}" target="_blank" rel="noopener noreferrer">Follow on Telegram ↗</a>` : ""}</div>
<ul><li><b>Read the terms</b>Every campaign shows its own dates, networks and task rules.</li><li><b>Never share keys</b>No legitimate airdrop asks for a seed phrase or private key.</li><li><b>Rewards vary</b>Listings describe opportunities; nothing here is a guarantee.</li></ul></div>`;
}

function renderListing(data: BlogDocumentData, origin: string): string {
  const page: BlogPage = data.page ?? { items: [], total: 0, page: 1, pageSize: 12, featured: [], latest: [] };
  const filtered = Boolean(data.search?.trim() || data.category?.trim());
  const firstPage = page.page <= 1;
  const showHighlights = !filtered && firstPage;
  const featured = showHighlights ? page.featured.slice(0, 4) : [];
  const latest = showHighlights ? page.latest.slice(0, 4) : [];
  const sort = data.sort ?? "custom";
  const activeCategory = data.categories.find((c) => c.slug === data.category || c.id === data.category);

  const catOptions = [`<option value="">All categories</option>`, ...data.categories.map((c) => `<option value="${e(c.slug)}"${activeCategory?.id === c.id ? " selected" : ""}>${e(c.name)}</option>`)].join("");
  const chips = data.categories.length
    ? `<nav class="chips" aria-label="Blog categories"><a class="chip" href="${e(listingHref(data, { category: undefined, page: undefined }))}"${!activeCategory ? ' aria-current="true"' : ""}>All</a>${data.categories.map((c) => `<a class="chip" href="${e(listingHref(data, { category: c.slug, page: undefined }))}"${activeCategory?.id === c.id ? ' aria-current="true"' : ""}>${e(c.name)}</a>`).join("")}</nav>`
    : "";

  const filters = `<section class="filters" aria-label="Search and filter articles"><div class="wrap">
<form class="filter-form" method="get" action="/blog" role="search">
<label class="field">Search articles<input class="input" type="search" name="search" value="${e(data.search ?? "")}" maxlength="120" placeholder="Keyword, project or topic"></label>
<label class="field">Category<select class="input" name="category">${catOptions}</select></label>
<label class="field">Sort<select class="input" name="sort"><option value="custom"${sort === "custom" ? " selected" : ""}>Editor’s order</option><option value="latest"${sort === "latest" ? " selected" : ""}>Latest first</option><option value="oldest"${sort === "oldest" ? " selected" : ""}>Oldest first</option></select></label>
<div class="field"><span aria-hidden="true">&nbsp;</span><button class="btn btn-primary" type="submit" style="min-height:44px">Apply</button></div>
</form>${chips}</div></section>`;

  const [lead, ...others] = featured;
  const featuredHtml = lead
    ? `<section class="section" aria-labelledby="featured-title"><div class="wrap"><div class="section-head"><div><p class="eyebrow">Editor’s pick</p><h2 id="featured-title" class="display">Featured</h2></div></div>
<div class="feature">${card(lead, "lead", true)}${others.length ? `<div class="stack">${others.map((p) => card(p, "row")).join("")}</div>` : ""}</div></div></section>`
    : "";
  const latestHtml = latest.length
    ? `<section class="section" style="padding-top:8px" aria-labelledby="latest-title"><div class="wrap"><div class="section-head"><div><p class="eyebrow">Just published</p><h2 id="latest-title" class="display">Latest</h2></div></div>
<div class="rail">${latest.map((p, i) => `<a href="${postPath(p.slug)}"><span class="n">${String(i + 1).padStart(2, "0")} · ${p.category ? e(p.category.name) : "Article"}</span><h3>${e(p.title)}</h3><span class="meta">${timeTag(p.publishedAt ?? p.updatedAt)}</span></a>`).join("")}</div></div></section>`
    : "";

  const from = page.total ? (page.page - 1) * page.pageSize + 1 : 0;
  const to = Math.min(page.page * page.pageSize, page.total);
  const heading = filtered ? (data.search?.trim() ? `Results for “${e(data.search.trim())}”` : activeCategory ? e(activeCategory.name) : "Filtered articles") : "All articles";
  const allHtml = `<section class="section" aria-labelledby="all-title" id="all"><div class="wrap"><div class="section-head"><div><p class="eyebrow">${activeCategory ? "Category" : "Archive"}</p><h2 id="all-title" class="display">${heading}</h2></div>${page.total ? `<p class="count" role="status">Showing ${from}–${to} of ${page.total}</p>` : ""}</div>
${page.items.length ? `<div class="grid">${page.items.map((p) => card(p)).join("")}</div>${pagination(data, page)}` : emptyState(data, filtered)}</div></section>`;

  const body = `<main id="main"><section class="masthead" aria-labelledby="blog-title"><div class="wrap">
<div class="rise"><span class="pill">Airdrop Launchpad · Field notes</span><h1 id="blog-title" class="display">Read before you <span>participate.</span></h1><p class="lede">Guides, platform updates and project explainers written by the Airdrop Launchpad editors — so you understand a campaign before you spend time on it.</p></div>
<div class="note rise" style="animation-delay:.12s"><strong>Editorial, not financial advice.</strong>Articles explain how campaigns work. Rewards, dates and eligibility are set by each project and can change; nothing published here is a guarantee.</div>
</div></section>${data.notice?.trim() ? `<div class="wrap"><div class="blog-notice" role="alert" data-testid="blog-notice">${e(data.notice.trim())}</div></div>` : ""}${filters}${featuredHtml}${latestHtml}${allHtml}</main>`;

  const canonicalPage = listingHref({ ...data, search: undefined }, { page: page.page > 1 ? page.page : undefined });
  const title = activeCategory ? `${activeCategory.name} articles · ${SITE} Blog` : `${SITE} Blog — airdrop guides and platform updates`;
  const description = "Editorial guides, project explainers and platform updates from Airdrop Launchpad. Learn how campaigns work before you participate.";
  return documentShell(data, {
    title,
    description,
    canonical: `${origin}${canonicalPage}`,
    image: `${origin}/brand/share-image.png`,
    type: "website",
    noindex: Boolean(data.preview || data.search?.trim() || data.notice?.trim()),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "Blog",
      name: `${SITE} Blog`,
      url: `${origin}/blog`,
      description,
      publisher: { "@type": "Organization", name: SITE, logo: { "@type": "ImageObject", url: `${origin}/brand/logo-full-colour.png` } },
      blogPost: page.items.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${origin}${postPath(p.slug)}`, datePublished: p.publishedAt ?? undefined })),
    },
    extra: [page.page > 1 ? `<link rel="prev" href="${e(origin + listingHref(data, { page: page.page - 1 }))}">` : "", page.page * page.pageSize < page.total ? `<link rel="next" href="${e(origin + listingHref(data, { page: page.page + 1 }))}">` : ""].join(""),
  }, body, "");
}

/* -------------------------------------------------------------- article */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "A") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function renderArticle(data: BlogDocumentData, origin: string): string {
  const article = data.article;
  if (!article) throw new Error("renderBlogDocument: article data is required for kind 'article'");
  const post = article.post;
  const canonical = absolute(origin, post.canonicalUrl) ?? `${origin}${postPath(post.slug)}`;
  const banner = safeUrl(post.banner?.url);
  const social = absolute(origin, post.socialImage?.url) ?? absolute(origin, post.banner?.url);

  const align = pick<"left" | "center" | "right">(post.bannerAlign, ALIGN, "left");
  const vpos = pick<"top" | "center" | "bottom">(post.bannerPosition, VPOS, "bottom");
  const imgPos = OBJECT_POSITION[pick(post.bannerImagePosition, IMGPOS, "center")];
  const textColor = color(post.bannerTextColor, "#ffffff");
  const overlay = color(post.bannerOverlayColor, "#0c1f22");
  const alpha = opacity(post.bannerOverlayOpacity);
  const bannerTitle = post.bannerTitle?.trim();
  const bannerSub = post.bannerSubtitle?.trim() || post.excerpt;
  const veil = alpha === 0 ? "transparent" : vpos === "center"
    ? `rgba(${hexToRgb(overlay)}, ${alpha})`
    : `linear-gradient(${vpos === "top" ? "180deg" : "0deg"}, rgba(${hexToRgb(overlay)}, ${Math.min(0.95, alpha + 0.25)}) 0%, rgba(${hexToRgb(overlay)}, ${alpha}) 45%, rgba(${hexToRgb(overlay)}, ${alpha * 0.35}) 100%)`;
  const publication = post.publishedAt ? timeTag(post.publishedAt) : "Not published";
  const updatedDiffers = post.updatedAt && post.publishedAt && fmtDate(post.updatedAt) !== fmtDate(post.publishedAt);
  const shareText = encodeURIComponent(post.title);
  const shareUrl = encodeURIComponent(canonical);

  const hero = `<section class="hero" aria-label="Article banner">${banner ? `<img class="bg" src="${e(banner)}" alt="" width="${Number(post.banner?.width) || 1200}" height="${Number(post.banner?.height) || 600}" style="object-position:${imgPos}" fetchpriority="high">` : ""}
<div class="veil" style="background:${veil}" aria-hidden="true"></div>
<div class="inner v-${vpos} a-${align}" style="color:${textColor}"><div class="copy rise">
${post.category ? `<a class="cat" href="/blog?category=${encodeURIComponent(post.category.slug)}">${e(post.category.name)}</a>` : ""}
${bannerTitle ? `<p class="ttl display">${e(bannerTitle)}</p>` : `<h1 class="ttl display">${e(post.title)}</h1>`}
${bannerSub ? `<p class="sub">${e(bannerSub)}</p>` : ""}
</div></div></section>`;

  const related = article.related.slice(0, 3);
  const body = `<main id="main" data-kind="article">${hero}
<div class="wrap"><a class="back" href="/blog">${ICON.back} Back to all articles</a>
<div class="article-grid"><article itemscope itemtype="https://schema.org/BlogPosting">
<div class="byline"><span class="avatar" aria-hidden="true">${e(initials(post.authorName))}</span><span class="who"><b itemprop="author">${e(post.authorName)}</b><span>${post.publishedAt ? "Published " : ""}${publication}${updatedDiffers ? ` · Updated ${timeTag(post.updatedAt)}` : ""}</span></span></div>
${bannerTitle ? `<h1 class="article-title display" itemprop="headline">${e(post.title)}</h1>` : ""}
${post.excerpt && (bannerTitle || post.bannerSubtitle?.trim()) ? `<p class="intro">${e(post.excerpt)}</p>` : ""}
<div class="prose" itemprop="articleBody">${post.contentHtml}</div>
${post.tags.length ? `<div class="tags" aria-label="Tags">${post.tags.map((t) => `<span class="tag">#${e(t)}</span>`).join("")}</div>` : ""}
${article.previous || article.next ? `<nav class="pn" aria-label="More articles">${article.previous ? `<a href="${postPath(article.previous.slug)}" rel="prev"><small>← Previous</small><b>${e(article.previous.title)}</b></a>` : "<span></span>"}${article.next ? `<a class="next" href="${postPath(article.next.slug)}" rel="next"><small>Next →</small><b>${e(article.next.title)}</b></a>` : ""}</nav>` : ""}
</article>
<aside class="side" aria-label="Article details">
<section class="panel"><h2>About this article</h2><dl class="facts"><dt>Author</dt><dd>${e(post.authorName)}</dd><dt>Published</dt><dd>${publication}</dd><dt>Updated</dt><dd>${timeTag(post.updatedAt) || "—"}</dd><dt>Category</dt><dd>${post.category ? e(post.category.name) : "—"}</dd></dl></section>
<section class="panel"><h2>Share</h2><div class="share">
<a href="https://twitter.com/intent/tweet?url=${shareUrl}&amp;text=${shareText}" target="_blank" rel="noopener noreferrer">X / Twitter</a>
<a href="https://t.me/share/url?url=${shareUrl}&amp;text=${shareText}" target="_blank" rel="noopener noreferrer">Telegram</a>
<a href="https://www.linkedin.com/sharing/share-offsite/?url=${shareUrl}" target="_blank" rel="noopener noreferrer">LinkedIn</a>
<a href="https://www.facebook.com/sharer/sharer.php?u=${shareUrl}" target="_blank" rel="noopener noreferrer">Facebook</a>
<button type="button" id="copy-link" data-url="${e(canonical)}">${ICON.link}<span>Copy link</span></button></div>
<p class="copy-status" id="copy-status" role="status" aria-live="polite"></p></section>
<p class="disclaimer">Editorial guidance from Airdrop Launchpad. Campaign terms are set by each project; rewards are never guaranteed. Never share a seed phrase or private key.</p>
</aside></div>
${related.length ? `<section class="section" aria-labelledby="related-title" style="border-top:1px solid var(--line)"><div class="section-head"><div><p class="eyebrow">Keep reading</p><h2 id="related-title" class="display">Related articles</h2></div><a class="more" href="/blog">All articles ${ICON.arrow}</a></div><div class="grid">${related.map((p) => card(p)).join("")}</div></section>` : ""}
</div></main>`;

  const title = post.seoTitle?.trim() || `${post.title} · ${SITE}`;
  const description = truncate(post.metaDescription?.trim() || post.excerpt || post.title, 300);
  const ogTitle = post.ogTitle?.trim() || title;
  const ogDescription = truncate(post.ogDescription?.trim() || description, 300);
  const extra = [
    `<meta property="article:published_time" content="${e(post.publishedAt ?? "")}">`,
    `<meta property="article:modified_time" content="${e(post.updatedAt)}">`,
    post.category ? `<meta property="article:section" content="${e(post.category.name)}">` : "",
    ...post.tags.map((t) => `<meta property="article:tag" content="${e(t)}">`),
    post.focusKeywords?.trim() ? `<meta name="keywords" content="${e(post.focusKeywords.trim())}">` : "",
    `<meta name="author" content="${e(post.authorName)}">`,
  ].join("");

  const script = `(function(){var b=document.getElementById('copy-link'),s=document.getElementById('copy-status');if(!b||!s)return;var t;function done(m,ok){s.textContent=m;b.setAttribute('data-state',ok?'done':'');var l=b.querySelector('span');if(l)l.textContent=ok?'Link copied':'Copy link';clearTimeout(t);t=setTimeout(function(){b.removeAttribute('data-state');if(l)l.textContent='Copy link';},2200);}
function fallback(u){var i=document.createElement('input');i.value=u;i.setAttribute('readonly','');i.style.position='absolute';i.style.left='-9999px';document.body.appendChild(i);i.select();var ok=false;try{ok=document.execCommand('copy');}catch(e){}document.body.removeChild(i);done(ok?'Link copied to clipboard.':'Copy unavailable — select the address bar to copy the link.',ok);}
b.addEventListener('click',function(){var u=b.getAttribute('data-url')||location.href;if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(u).then(function(){done('Link copied to clipboard.',true);},function(){fallback(u);});}else{fallback(u);}});})();`;

  return documentShell(data, {
    title,
    ogTitle,
    ogDescription,
    description,
    canonical,
    image: social,
    type: "article",
    noindex: Boolean(data.preview),
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      headline: post.title,
      description,
      image: social ? [social] : undefined,
      datePublished: post.publishedAt ?? undefined,
      dateModified: post.updatedAt,
      author: { "@type": "Person", name: post.authorName },
      publisher: { "@type": "Organization", name: SITE, logo: { "@type": "ImageObject", url: `${origin}/brand/logo-full-colour.png` } },
      mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
      articleSection: post.category?.name,
      keywords: post.tags.length ? post.tags.join(", ") : undefined,
    },
    extra,
  }, body, data.preview ? "" : script);
}

export function renderBlogDocument(data: BlogDocumentData): string {
  const origin = cleanOrigin(data.origin);
  // Anything not publicly live is always rendered as a private, noindexed preview.
  if (data.kind === "article" && data.article) {
    const p = data.article.post as { status?: string; isActive?: boolean };
    if (p.status !== "published" || p.isActive === false) data = { ...data, preview: true };
  }
  return data.kind === "article" ? renderArticle(data, origin) : renderListing(data, origin);
}
