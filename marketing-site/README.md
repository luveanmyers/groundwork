# Marketing site: article publisher

The SetOut marketing site (setoutravelgroup.com) is a static site hosted on
Wix headless. Articles are written in the Wix CMS (Articles and Categories
collections) and turned into static pages here, so every article's text is in
the HTML. Search engines and AI crawlers that don't run JavaScript can read
them (LUV-105).

This folder is not part of the app. It isn't loaded by `index.html` or cached
by `sw.js`.

## Publishing an article

Luvean writes the article in the Wix dashboard, then asks Claude to publish.

1. Export the CMS: query `Articles` (with `includeReferencedItems: ["categories"]`)
   and `Categories` through the Wix Data API, and save the result as
   `{ "articles": [...], "categories": [...] }` in `cms.json` (git-ignored).
2. Build:
   ```bash
   node marketing-site/build/build.mjs cms.json out              # live root
   node marketing-site/build/build.mjs cms.json out --prefix=/preview   # test area
   ```
   Add `--index` only after the domain is connected (LUV-83). Until then
   every page carries `noindex`.
3. Upload the files in `out/` with Wix `headless.files.patch` (literal paths;
   never `UploadHeadlessWebsiteFiles` for single files, since it strips a
   lone wrapping folder).
4. Check one article URL with a plain HTTP fetch (no JavaScript): the article
   text and the `application/ld+json` block must be in the response.

To link one article to another, use the full address in the CMS
(`https://www.setoutravelgroup.com/articles/<slug>.html`). The build turns it into
a site path, so the link also works before the domain is connected.

The build skips, and lists, any article with a bad slug (it must be lowercase
words joined by hyphens), no publish date, or a publish date in the future.

## URLs are the contract

Articles live at `/articles/<slug>.html`. Wix static hosting serves exact
file paths only, so folder-style URLs (`/articles/<slug>/`) return 404. Once
an article is indexed its URL must not change.

`lib/rich-content.js` and `lib/media.js` are copies of the site's
`js/wix/` helpers, which turn Wix rich content into HTML.
