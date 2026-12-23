// SetOut article publisher (LUV-105).
// Turns the Wix CMS (Articles + Categories) into static pages whose text is in the HTML,
// so search engines and AI crawlers can read every article without running JavaScript.
//
//   node build/build.mjs <cms.json> <outDir> [--prefix=/preview] [--index]
//
// cms.json  : { articles: [dataItems], categories: [dataItems] } from the Wix Data query
//             (Articles queried with includeReferencedItems: ["categories"]).
// --prefix  : path the site lives under ("" for the live root, "/preview" for the test area).
// --index   : allow indexing. Leave OFF until LUV-83 (domain connected); pages carry noindex.
//
// Writes:
//   articles/<slug>.html         one page per published article (publishDate <= today)
//   tips.html                    the list, pre-rendered; ?category=<slug> filters in the browser
//   article.html                 old address: forwards ?slug=<slug> to /articles/<slug>.html
//   sitemap.xml, robots.txt
//
// URLs are the contract: /articles/<slug>.html must never change once indexed.
// (Wix static hosting serves exact file paths only, so no folder-style clean URLs.)
import fs from "node:fs";
import path from "node:path";
import { richContentToHtml, richContentToText, escapeHtml, imageValue } from "./lib/rich-content.js";
import { imgSrc } from "./lib/media.js";

const SITE = "https://www.setoutravelgroup.com"; // canonical origin: Wix serves the site on www and redirects the bare domain to it
const AUTHOR = {
  name: "Luvean Myers",
  role: "SetOut Founder and Principal Trip Designer",
  url: "/about/luvean-myers.html", // author bio page (LUV-106)
  // DRAFT bio, awaiting Luvean's approval. Third person, no photo (she isn't featured on the site).
  bio: [
    "Luvean Myers is the founder of SetOut and its principal trip designer.",
    "Before SetOut, she spent more than a decade as a strategy consultant, helping companies turn big ambitions into focused plans. She brings the same discipline to travel: dream big, then choose well."
  ]
};
const STRIPS = {
  "planning-tips": "linear-gradient(180deg, #26306F, #9A5F86)",
  "packing": "linear-gradient(180deg, #F2736A, #FFB25E)",
  "getting-around": "linear-gradient(180deg, #3A8FC4, #4FC6D8)",
  "destinations": "linear-gradient(180deg, #2E9C8A, #5FCB9A)"
};
const DEFAULT_STRIP = "linear-gradient(180deg, #4E3A9A, #E8687A)";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SLUG_OK = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const args = process.argv.slice(2);
const [cmsPath, outDir] = args.filter((a) => !a.startsWith("--"));
const PREFIX = (args.find((a) => a.startsWith("--prefix=")) || "--prefix=").slice(9).replace(/\/$/, "");
const INDEX = args.includes("--index");
if (!cmsPath || !outDir) {
  console.error("usage: node build/build.mjs <cms.json> <outDir> [--prefix=/preview] [--index]");
  process.exit(1);
}

const e = (s) => escapeHtml(String(s == null ? "" : s));
const p = (u) => PREFIX + u; // site path, with the test-area prefix when building a preview
const abs = (u) => SITE + u; // canonical URL (always the live root, never the preview)

function dateOf(v) {
  const s = v && typeof v === "object" ? v.$date : v;
  const m = s && String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: +m[1], m: +m[2], d: +m[3], iso: m[0] } : null;
}
const niceDate = (v) => { const d = dateOf(v); return d ? `${MONTHS[d.m - 1]} ${d.d}, ${d.y}` : ""; };

/* ---------- read the CMS snapshot ---------- */
const cms = JSON.parse(fs.readFileSync(cmsPath, "utf8"));
const today = new Date().toISOString().slice(0, 10);
const problems = [];
const articles = cms.articles.map((item) => {
  const d = item.data || {};
  const cats = (d.categories || []).filter((c) => c && typeof c === "object" && c.title)
    .map((c) => ({ title: c.title, slug: c.slug || "", order: typeof c.order === "number" ? c.order : 99 }))
    .sort((a, b) => a.order - b.order);
  return {
    id: item.id, title: d.title || "", slug: d.slug || "", excerpt: d.excerpt || "",
    seoTitle: d.seoTitle || "", inBrief: d.inBrief || null, readTime: d.readTime || "",
    date: dateOf(d.publishDate), created: String((d._createdDate && d._createdDate.$date) || d._createdDate || ""), updated: dateOf(d._updatedDate), cats, body: d.body, cover: d.coverImage
  };
}).filter((a) => {
  if (!a.title || !a.slug) { problems.push(`skipped "${a.title || a.id}": no title or slug`); return false; }
  if (!SLUG_OK.test(a.slug)) { problems.push(`skipped "${a.title}": slug "${a.slug}" must be lowercase words joined by hyphens`); return false; }
  if (!a.date) { problems.push(`skipped "${a.title}": no publish date`); return false; }
  if (a.date.iso > today) { problems.push(`held "${a.title}": scheduled for ${a.date.iso}`); return false; }
  return true;
}).sort((a, b) => b.date.iso.localeCompare(a.date.iso) || b.created.localeCompare(a.created)); // same day: newest entry first

/* ---------- shared bits ---------- */
const articleUrl = (a) => `/articles/${a.slug}.html`;
const categoryUrl = (c) => `/tips.html?category=${encodeURIComponent(c.slug)}`;
const strip = (a) => (a.cats[0] && STRIPS[a.cats[0].slug]) || DEFAULT_STRIP;
const meta = (a) => [a.readTime, niceDate(a.date.iso)].filter(Boolean).map(e).join(" · ");
const tagLinks = (a) => a.cats.map((c) => `<a class="pill tag" href="${e(p(categoryUrl(c)))}">${e(c.title)}</a>`).join("");

function head({ title, description, canonical, ogType = "website", extra = "" }) {
  return `<!doctype html>
<html lang="en">
<head>
${INDEX ? "" : '<meta name="robots" content="noindex, nofollow">\n'}<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)}</title>
<meta name="description" content="${e(description)}">
${canonical ? `<link rel="canonical" href="${e(canonical)}">\n` : ""}<meta property="og:site_name" content="SetOut">
<meta property="og:title" content="${e(title.replace(/ \| SetOut$/, ""))}">
<meta property="og:description" content="${e(description)}">
<meta property="og:type" content="${ogType}">
${canonical ? `<meta property="og:url" content="${e(canonical)}">\n` : ""}<meta name="twitter:card" content="summary_large_image">
${extra}<link rel="icon" href="${p("/img/favicon.svg")}" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400..700&family=Figtree:wght@400;500;600;700&family=Bricolage+Grotesque:wght@800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${p("/site.css?v=6")}">
</head>`;
}

const foot = (inline = "") => `<div data-site-waitlist></div>
<div data-site-footer></div>
</div>
<script src="${p("/js/chrome.js?v=2")}"></script>
<script type="module" src="/js/waitlist.js?v=2"></script>
${inline}</body>
</html>
`;

/* ---------- one article ---------- */
function photoSrc(value) {
  const w = +((value.match(/originWidth=(\d+)/) || [])[1] || 0);
  const h = +((value.match(/originHeight=(\d+)/) || [])[1] || 0);
  return imgSrc(value, 1200, w && h ? Math.round(1200 * h / w) : 800);
}
function captionOf(node) {
  const cap = (node.nodes || []).find((n) => n.type === "CAPTION");
  return cap ? (cap.nodes || []).map((t) => (t.textData && t.textData.text) || "").join("") : "";
}
// Links to our own pages are written in the CMS with the full setoutravelgroup.com address (with or without www).
// Make them site paths, so they work on any host and open in the same tab.
const siteLinks = (html) => html.replace(/href="https:\/\/(?:www\.)?setoutravelgroup\.com(\/[^"]*)"[^>]*/g, (_, u) => `href="${p(u)}"`);
function bodyHtml(body) {
  return ((body && body.nodes) || []).map((node) => {
    if (node.type === "IMAGE") {
      const value = imageValue(node.imageData && node.imageData.image);
      if (!value) return "";
      const cap = captionOf(node);
      return `<figure style="margin: 40px 0"><img src="${e(photoSrc(value))}" alt="${e((node.imageData && node.imageData.altText) || "")}" loading="lazy" decoding="async" style="margin: 0">` +
        (cap ? `<figcaption class="muted" style="margin-top: 12px; font-size: 15px; line-height: 1.5; text-align: center">${e(cap)}</figcaption>` : "") + "</figure>";
    }
    return siteLinks(richContentToHtml({ nodes: [node] }, (v, w, h) => imgSrc(v, w, h)));
  }).join("");
}
// "In brief": an HBR-style summary box. The CMS field may be rich content or plain text.
function inBriefHtml(v) {
  if (!v) return "";
  const inner = typeof v === "object" && v.nodes ? richContentToHtml(v, (x, w, h) => imgSrc(x, w, h))
    : String(v).split(/\n{2,}/).map((para) => `<p>${e(para.trim())}</p>`).join("");
  if (!inner.trim()) return "";
  return `<aside class="card in-brief" aria-label="In brief" style="margin: 0 0 40px; padding: 26px 30px; border-left: 6px solid #8A2F62">
<p style="margin: 0 0 8px; font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #8A2F62">In brief</p>
<div class="prose" style="font-size: 17px">${inner}</div>
</aside>`;
}

function articlePage(a, all) {
  const url = articleUrl(a);
  const title = a.seoTitle || `${a.title} | SetOut`;
  const description = a.excerpt || richContentToText(a.body).slice(0, 155);
  const cover = a.cover ? imgSrc(a.cover, 1200, 630) : "";
  const ld = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: a.title,
    description,
    datePublished: a.date.iso,
    dateModified: (a.updated && a.updated.iso > a.date.iso ? a.updated : a.date).iso,
    author: { "@type": "Person", name: AUTHOR.name, jobTitle: AUTHOR.role, url: abs(AUTHOR.url) },
    publisher: { "@type": "Organization", name: "SetOut", url: SITE + "/" },
    mainEntityOfPage: abs(url),
    articleSection: a.cats.map((c) => c.title),
    ...(cover ? { image: cover } : {})
  };
  const extra =
    `<meta property="article:published_time" content="${a.date.iso}">\n` +
    `<meta name="author" content="${e(AUTHOR.name)}">\n` +
    (cover ? `<meta property="og:image" content="${e(cover)}">\n` : "") +
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n` +
    // CMS tables wrap each cell's text in <p>; drop its margins so rows stay compact.
    `<style>.prose table td p{margin:0}.prose table td{vertical-align:top}</style>\n`;

  const main = a.cats[0];
  const others = all.filter((x) => x.slug !== a.slug);
  const same = main ? others.filter((x) => x.cats.some((c) => c.slug === main.slug)) : [];
  const pick = same.concat(others.filter((x) => !same.includes(x))).slice(0, 2);
  const keep = pick.length ? `<section class="wrap" style="padding-bottom: 120px">
<h2 class="serif" style="margin: 0 0 24px; font-size: 34px; font-weight: 500; letter-spacing: -0.01em">Keep reading</h2>
<div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 24px">` +
    pick.map((x) => `<article class="card" style="position: relative; display: flex; flex-direction: column; overflow: hidden">` +
      `<div aria-hidden="true" style="height: 10px; background: ${strip(x).replace("180deg", "90deg")}"></div>` +
      `<div style="padding: 22px 24px 26px; display: flex; flex-direction: column; gap: 10px">` +
      `<div style="display: flex; flex-wrap: wrap; gap: 8px">${tagLinks(x)}</div>` +
      `<h3 class="serif" style="margin: 0; font-size: 22px; line-height: 1.25; font-weight: 500"><a class="card-link" href="${e(p(articleUrl(x)))}">${e(x.title)}</a></h3>` +
      `<p class="muted" style="margin: 0; font-size: 14px; font-weight: 600">${e(x.readTime)}</p>` +
      "</div></article>").join("") + "</div></section>" : "";

  return head({ title, description, canonical: abs(url), ogType: "article", extra }) + `
<body>
<div class="wash">

<header class="page-head slim">
  <svg class="waves" aria-hidden="true" viewBox="0 0 1440 48" preserveAspectRatio="none">
    <defs><filter id="wdS" x="-5%" y="-60%" width="110%" height="220%"><feDropShadow dx="0" dy="-6" stdDeviation="6" flood-color="#10173A" flood-opacity=".3"></feDropShadow></filter></defs>
    <path d="M0 22 C240 6 460 24 700 14 C940 4 1120 22 1300 14 C1370 11 1410 12 1440 11 L1440 48 L0 48Z" fill="rgba(255,255,255,.3)" filter="url(#wdS)"></path>
    <path d="M0 36 C260 22 520 36 780 28 C1020 20 1220 32 1440 24 L1440 48 L0 48Z" fill="#FFF6EF" filter="url(#wdS)"></path>
  </svg>
  <div class="nav-fade" aria-hidden="true"></div>
  <nav data-site-nav="article"></nav>
</header>

<main id="article">
<article>
  <div class="article-head" style="max-width: 880px; margin: 0 auto; padding: 32px 32px 40px; box-sizing: border-box">
    <a href="${p("/tips.html")}" class="muted" style="display: inline-block; font-size: 15px; font-weight: 600; text-decoration: none">← Tips &amp; articles</a>
    ${a.cats.length ? `<div style="margin-top: 28px; display: flex; flex-wrap: wrap; gap: 8px">${tagLinks(a)}</div>` : ""}
    <h1 class="serif" style="margin: 16px 0 0; font-size: 60px; line-height: 1.06; font-weight: 500; letter-spacing: -0.02em; color: #1A1420">${e(a.title)}</h1>
    ${a.excerpt ? `<p class="muted" style="margin: 20px 0 0; font-size: 21px; line-height: 1.5">${e(a.excerpt)}</p>` : ""}
    <p class="muted" style="margin: 16px 0 0; font-size: 15px; font-weight: 600">By <a href="${p(AUTHOR.url)}" rel="author" style="color: inherit">${e(AUTHOR.name)}</a>, ${e(AUTHOR.role)} · <time datetime="${a.date.iso}">${e(niceDate(a.date.iso))}</time>${a.readTime ? " · " + e(a.readTime) : ""}</p>
  </div>
  <div class="prose" style="max-width: 880px; margin: 0 auto; padding: 8px 32px 80px; box-sizing: border-box">
${inBriefHtml(a.inBrief)}${bodyHtml(a.body)}${main ? `<p style="margin: 48px 0 0; padding-top: 24px; border-top: 1px solid rgba(80,30,60,.12)"><a href="${e(p(categoryUrl(main)))}" style="font-size: 17px; font-weight: 700; color: #8A2F62; text-decoration: none">More on ${e(main.title.toLowerCase())} →</a></p>` : ""}
  </div>
</article>

  <section style="max-width: 880px; margin: 0 auto; padding: 0 32px 80px; box-sizing: border-box">
    <div class="card" style="padding: 28px 32px; display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between">
      <div style="flex: 1 1 300px; min-width: 0">
        <h2 class="serif" style="margin: 0; font-size: 24px; font-weight: 500">Planning a trip like this?</h2>
        <p class="muted" style="margin: 6px 0 0; font-size: 16px; line-height: 1.55">Save the ideas, build the days, and bring in a planner if you want a hand.</p>
      </div>
      <a class="btn" href="${p("/how-it-works.html")}" style="padding: 14px 24px">See how it works</a>
    </div>
  </section>
${keep}
</main>

` + foot();
}

/* ---------- the list ---------- */
function tipsPage(all) {
  const seen = new Set(); const cats = [];
  all.forEach((a) => a.cats.forEach((c) => { if (!seen.has(c.slug)) { seen.add(c.slug); cats.push(c); } }));
  cats.sort((a, b) => a.order - b.order);
  const catAttr = (a) => e(a.cats.map((c) => c.slug).join(" "));
  const topics = cats.length ? `<nav class="topics" data-topics aria-label="Article topics">` +
    `<span class="muted" style="font-size: 14px; font-weight: 600; margin-right: 4px">Browse by topic</span>` +
    `<a href="${p("/tips.html")}" data-topic="" aria-current="page">All</a>` +
    cats.map((c) => `<a href="${e(p(categoryUrl(c)))}" data-topic="${e(c.slug)}" data-title="${e(c.title)}">${e(c.title)}</a>`).join("") + "</nav>" : "";

  const feature = (a) => `<article class="card" data-item data-cats="${catAttr(a)}" style="position: relative; border-radius: 28px; overflow: hidden">` +
    `<div aria-hidden="true" style="height: 14px; background: linear-gradient(90deg, #10173A 0%, #4E3A9A 30%, #A2448A 55%, #E8687A 75%, #FFB08A 100%)"></div>` +
    `<div class="feature-card" style="padding: 36px 40px 40px; display: flex; flex-direction: column; gap: 14px">` +
    `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px">${tagLinks(a)}` +
    `<span class="muted" style="font-size: 13px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase">Newest</span></div>` +
    `<h2 class="serif" style="margin: 0; font-size: 42px; line-height: 1.1; font-weight: 500; letter-spacing: -0.01em"><a class="card-link" href="${e(p(articleUrl(a)))}">${e(a.title)}</a></h2>` +
    (a.excerpt ? `<p class="muted" style="margin: 0; max-width: 620px; font-size: 18px; line-height: 1.6">${e(a.excerpt)}</p>` : "") +
    `<p class="muted" style="margin: 4px 0 0; font-size: 14px; font-weight: 600">${meta(a)}</p></div></article>`;
  const row = (a) => `<article class="tip-row" data-item data-cats="${catAttr(a)}"><div class="bar" aria-hidden="true" style="background: ${strip(a)}"></div>` +
    `<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px">` +
    `<div style="display: flex; flex-wrap: wrap; gap: 8px">${tagLinks(a)}</div>` +
    `<h3><a class="card-link" href="${e(p(articleUrl(a)))}">${e(a.title)}</a></h3>` +
    (a.excerpt ? `<p class="muted" style="margin: 0; font-size: 16px; line-height: 1.55">${e(a.excerpt)}</p>` : "") +
    `<p class="muted" style="margin: 2px 0 0; font-size: 14px; font-weight: 600">${meta(a)}</p></div></article>`;

  // Every article is in the HTML. A topic filter (?category=) only hides what doesn't match,
  // in the browser; crawlers always see the full list.
  const filter = `<script>
(function () {
  var want = new URLSearchParams(location.search).get("category");
  var nav = document.querySelector("[data-topics]");
  var link = want && nav && nav.querySelector('[data-topic="' + want.replace(/[^a-z0-9-]/g, "") + '"]');
  if (!link) return;
  nav.querySelectorAll("a").forEach(function (x) { x.removeAttribute("aria-current"); });
  link.setAttribute("aria-current", "page");
  document.title = link.getAttribute("data-title") + " | Tips & articles | SetOut";
  document.querySelectorAll("[data-item]").forEach(function (x) {
    x.hidden = (" " + x.getAttribute("data-cats") + " ").indexOf(" " + want + " ") === -1;
  });
  var feat = document.querySelector("[data-featured] [data-item]");
  var head = document.querySelector("[data-more-head]");
  if (head && feat && feat.hidden) head.hidden = true;
})();
</script>
`;

  return head({
    title: "Tips & articles | SetOut",
    description: "From the planner’s notebook: practical how-tos for planning and getting around, from packing to timetables.",
    canonical: abs("/tips.html")
  }) + `
<body>
<div class="wash">

<header class="page-head">
  <svg class="waves" aria-hidden="true" viewBox="0 0 1440 200" preserveAspectRatio="none">
    <defs><filter id="wdH" x="-5%" y="-40%" width="110%" height="180%"><feDropShadow dx="0" dy="-10" stdDeviation="10" flood-color="#10173A" flood-opacity=".3"></feDropShadow></filter></defs>
    <path d="M0 70 C220 20 420 60 640 34 C860 10 1040 70 1240 40 C1340 25 1400 30 1440 28 L1440 200 L0 200Z" fill="rgba(255,255,255,.22)" filter="url(#wdH)"></path>
    <path d="M0 120 C240 80 460 125 700 95 C940 65 1120 120 1300 95 C1370 86 1410 88 1440 85 L1440 200 L0 200Z" fill="rgba(255,255,255,.4)" filter="url(#wdH)"></path>
    <path d="M0 170 C260 140 520 168 780 150 C1020 134 1220 158 1440 144 L1440 200 L0 200Z" fill="#FFF6EF" filter="url(#wdH)"></path>
  </svg>
  <div class="nav-fade" aria-hidden="true"></div>
  <nav data-site-nav="tips"></nav>
  <div class="page-head-inner">
    <p class="kicker">Tips &amp; articles</p>
    <h1>From the planner’s notebook.<br><em>The stuff we’d tell a friend.</em></h1>
    <p class="lede" style="max-width: 657px">Practical how-tos for planning and getting around, from packing to timetables.</p>
  </div>
</header>

<main id="tips" class="wrap" style="max-width: 920px; padding-top: 24px; padding-bottom: 120px">
  ${topics}
  ${all.length ? "" : '<p class="status" role="status">The first articles are on their way.</p>'}
  <div data-featured>${all[0] ? feature(all[0]) : ""}</div>
  <div data-more>${all.length > 1 ? `<h2 class="serif" data-more-head style="margin: 56px 0 8px; font-size: 30px; font-weight: 500; letter-spacing: -0.01em">More tips</h2>` + all.slice(1).map(row).join("") : ""}</div>
</main>

` + foot(filter);
}


/* ---------- author bio ---------- */
function authorPage(all) {
  const url = AUTHOR.url;
  const description = AUTHOR.bio.join(" ");
  const ld = {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    mainEntity: { "@type": "Person", name: AUTHOR.name, jobTitle: AUTHOR.role, description, url: abs(url),
      worksFor: { "@type": "Organization", name: "SetOut", url: SITE + "/" } }
  };
  const extra = `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n`;
  const list = all.map((a) => `<article class="tip-row"><div class="bar" aria-hidden="true" style="background: ${strip(a)}"></div>` +
    `<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px">` +
    `<h3><a class="card-link" href="${e(p(articleUrl(a)))}">${e(a.title)}</a></h3>` +
    (a.excerpt ? `<p class="muted" style="margin: 0; font-size: 16px; line-height: 1.55">${e(a.excerpt)}</p>` : "") +
    `<p class="muted" style="margin: 2px 0 0; font-size: 14px; font-weight: 600">${meta(a)}</p></div></article>`).join("");
  return head({ title: `${AUTHOR.name}, ${AUTHOR.role} | SetOut`, description, canonical: abs(url), ogType: "profile", extra }) + `
<body>
<div class="wash">

<header class="page-head slim">
  <svg class="waves" aria-hidden="true" viewBox="0 0 1440 48" preserveAspectRatio="none">
    <defs><filter id="wdS" x="-5%" y="-60%" width="110%" height="220%"><feDropShadow dx="0" dy="-6" stdDeviation="6" flood-color="#10173A" flood-opacity=".3"></feDropShadow></filter></defs>
    <path d="M0 22 C240 6 460 24 700 14 C940 4 1120 22 1300 14 C1370 11 1410 12 1440 11 L1440 48 L0 48Z" fill="rgba(255,255,255,.3)" filter="url(#wdS)"></path>
    <path d="M0 36 C260 22 520 36 780 28 C1020 20 1220 32 1440 24 L1440 48 L0 48Z" fill="#FFF6EF" filter="url(#wdS)"></path>
  </svg>
  <div class="nav-fade" aria-hidden="true"></div>
  <nav data-site-nav="article"></nav>
</header>

<main style="max-width: 880px; margin: 0 auto; padding: 32px 32px 120px; box-sizing: border-box">
  <a href="${p("/tips.html")}" class="muted" style="display: inline-block; font-size: 15px; font-weight: 600; text-decoration: none">← Tips &amp; articles</a>
  <p style="margin: 28px 0 0; font-size: 13px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #8A2F62">About the author</p>
  <h1 class="serif" style="margin: 10px 0 0; font-size: 52px; line-height: 1.08; font-weight: 500; letter-spacing: -0.02em; color: #1A1420">${e(AUTHOR.name)}</h1>
  <p class="muted" style="margin: 10px 0 0; font-size: 19px; font-weight: 600">${e(AUTHOR.role)}</p>
  <div class="prose" style="margin-top: 28px">${AUTHOR.bio.map((b) => `<p>${e(b)}</p>`).join("")}</div>
  <h2 class="serif" style="margin: 56px 0 8px; font-size: 30px; font-weight: 500; letter-spacing: -0.01em">Articles</h2>
  ${list}
</main>

` + foot();
}

/* ---------- old address ---------- */
function forwardPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>Tips &amp; articles | SetOut</title>
<script>
(function () {
  var s = new URLSearchParams(location.search).get("slug") || "";
  location.replace(/^[a-z0-9-]+$/.test(s) ? "${p("/articles/")}" + s + ".html" : "${p("/tips.html")}");
})();
</script>
</head>
<body><p>This page has moved. <a href="${p("/tips.html")}">See all tips &amp; articles</a>.</p></body>
</html>
`;
}

/* ---------- write ---------- */
const files = {};
for (const a of articles) files[`articles/${a.slug}.html`] = articlePage(a, articles);
files["tips.html"] = tipsPage(articles);
files[AUTHOR.url.slice(1)] = authorPage(articles);
files["article.html"] = forwardPage();
const urls = [["/", null], ["/how-it-works.html", null], ["/faq.html", null], ["/tips.html", articles[0] && articles[0].date.iso], [AUTHOR.url, null]]
  .concat(articles.map((a) => [articleUrl(a), (a.updated && a.updated.iso > a.date.iso ? a.updated : a.date).iso]));
files["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `  <url><loc>${abs(u)}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;
// Search and AI crawlers are all welcome (GPTBot, ClaudeBot, PerplexityBot, Google-Extended...).
files["robots.txt"] = `User-agent: *
Allow: /
Disallow: /preview/

Sitemap: ${abs("/sitemap.xml")}
`;

for (const [rel, text] of Object.entries(files)) {
  const full = path.join(outDir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}
console.log(JSON.stringify({ prefix: PREFIX || "(root)", indexable: INDEX, published: articles.map((a) => articleUrl(a)), files: Object.keys(files), problems }, null, 1));
