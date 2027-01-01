# 0048. The marketing site: a route tree per language, chrome read in-process, English marked

- **Status:** Accepted (with known gaps — see Consequences)
- **Date:** 2027-01-01
- **Deciders:** Owner (storefront-billing D-21) and planner (rulings on the marketing site in two languages)
- **Tags:** `marketing`, `localization`, `routing`, `nextjs`, `accessibility`

## Context

[ADR-0045](0045-cms-managed-localization.md) makes a language a row of the CMS catalog and gives every page section one row per language, with English behind it. [ADR-0046](0046-chrome-and-seo-as-cms-sections.md) puts the site chrome (menu, footer, lead form, error pages) and the page SEO into the same sections. Neither says how `apps/marketing` turns an address into a language, how its components get the stored words, or what a visitor of a partly translated page is told about the parts that are still English.

The forces:

- Every English address must stay what it is, and both `/about` and `/uk/about` must answer `revalidatePath(path)` with no type (ADR-0046, decision 5).
- The coach enables and disables languages without a deploy, so whether `/uk` exists is known only from the database, per request. The answer has to be a real 404 status, not an error page under a 200.
- In Next.js a `loading.tsx` above a page starts the response before the page runs. A `notFound()` raised below it is a 200.
- The chrome stands on every page, the 404 and the error page included, and most of its parts are client components.
- The public API limits requests per caller address. A layout that read the chrome over the HTTP loopback ([ADR-0010](0010-bff-via-http-loopback-for-rsc.md)) would spend the server's own limit on every page view.
- The production build has no database.

## Decision

1. **Two root layouts, no rewrite.** English pages live under `app/(en)`, every other language under `app/[locale]`. `proxy.ts` rewrites no address. A page is defined once, in `modules/<page>/page.ts` with `defineSitePage` (its slug, its read, its content component), and each tree holds a route file that only binds that definition to a language with `englishRoute` or `localizedRoute`. The blog exists in English only and has no file under `[locale]`.
2. **The status is decided above `loading.tsx`.** `app/[locale]/(site)/layout.tsx` is the guard: `requirePageLocale` calls `notFound()` for a segment that is malformed, unknown, disabled or `en`. The pages and their `loading.tsx` stand below it in the `(pages)` group. `app/[locale]/(site)/[...rest]/page.tsx` stands beside that group and answers 404 for every address no page owns. The guard, each localized page and its `generateMetadata` ask the same question, answered once per render by a cached read; `generateMetadata` must ask too, or the browser shows the page's title on a 404. A malformed segment never reaches the database. A 404 is drawn in the language of its address when that language is enabled and in English otherwise.
3. **Every page renders per request.** Both root layouts export `dynamic = "force-dynamic"`, so the build needs no database and nothing is served stale.
4. **The chrome, the language list and a page's `seo` section are read in-process.** `SiteShell` calls `readSite(locale)`, which calls `cmsPagesPublicApi.getSitePage` and `cmsLocalePublicApi.getEnabledLocales` from `@repo/api-server/cms` directly. `generateMetadata` of the six pages calls `readPageSeo(slug, locale)`, which calls `cmsPagesPublicApi.getPageSeo`: that one section, with English behind it, and nothing else of the page. These reads are an exception to ADR-0010: they are public, have no session, and repeat on every page. The metadata is read apart from the page because `next/link` prefetches the head of every visible link. When the metadata came with the page's content, one view of the home page made seven requests to the public route, all from the server's own address and all against its limit of 30 a minute. The content of a page is still read over the loopback route, once per render, and only when the page itself is rendered.
5. **Every chrome word has its English default behind it, word by word.** `resolveSiteChrome` takes each word from the served `site` section and, where the word or the section is missing or blank, from `SECTION_DEFAULTS`. Words that have no entry there (the program grid's labels, the contact form's labels and messages) have their English in `LISTING_FALLBACKS`. The public API still returns stored rows only. `SECTION_DEFAULTS` is frozen, and the resolver returns new objects that hold strings.
6. **A failed chrome read does not take an English page down.** The page shows the defaults and no language switch, and `marketing.site.chrome_unavailable` is logged as an error. A page of another language whose catalog cannot be read is a 500 and never a 404. A page whose `seo` section cannot be read keeps its content and takes its default title and description, and `marketing.page.seo_unavailable` is logged as a warning. An in-process read that has not answered in 5 seconds counts as failed, so a database that hangs holds a page back for seconds and not for as long as it hangs. The limit is one per read, and reads that wait for each other add up: a page of another language asks the catalog first and reads the chrome after it, so on a hanging catalog it answers after two limits, 10 seconds.
7. **The public answers say which language each part was served in.** A page response carries `servedLocales`, one entry per section, `null` for a section that was not served; a product and a program option of the contact form carry `servedLocale`. The site turns it into the HTML `lang` attribute, relative to the page and to the element around it: English inside a Ukrainian page says `lang="en"`, and a Ukrainian card inside a section that fell back to English says `lang="uk"`. Inside a page in English only the links of the language switch carry the attribute. Reviews have no language in the CMS and carry no mark.
8. **One link rule.** `localizedHref` gives an internal path the page's prefix and keeps its query and hash. It leaves alone an external address, a bare hash, `mailto:` and `tel:`, a path into the blog, and a path whose first segment is already a language code. Components reach it through `SiteLink` or `useSite().href`. ESLint refuses `next/link`, `useRouter`, `redirect` and `permanentRedirect` elsewhere in the app, and an internal `href` written as a plain string everywhere: a page is named through `PAGE_SLUG_PATH_MAP`. The coach writes each link once, in English form.
9. **The personal image of the About page is deleted by the server, after the save, when nothing names it.** `updateSection` notes the image the row held, and after the commit deletes its file if no stored section of any page or language mentions it. A failed delete is a monitoring warning and never fails the save. Files of the other page images stay in storage when they are replaced.

## Consequences

- **Positive:** every English address and both revalidation paths stay as they were. A language appears and disappears with one switch in the admin, with correct status codes. A screen reader changes its voice where the language changes. A visitor never meets an empty label, and the site keeps working in English while the CMS cannot be read.
- **Negative:** changing the language is a full page load, because the root layout changes. A page offered in every language needs two route files. Each full load adds the chrome queries to the render, and Next renders a 404 twice, so a 404 reads twice and logs a failed chrome read twice. Nothing is cached. Each head that `next/link` prefetches reads the database directly, outside the limiter of the public route: one query for an English page, three for a page in another language. An unreadable `seo` section is reported once per head. `/blog/<unknown>` still answers 200 with an "Article Not Found" title. The price period on a product card ("month") is English in every language. The sitemap lists English addresses only, and pages carry no `hreflang` link tags.
- **Neutral:** of the `href` values lint sees a plain string only. A template literal, a variable or a spread on a plain MUI `Button` passes; such an address has to go through `useSite().href` and is checked in review. A failed read of a page's content shows the error page in the page's language with status 200, because the response has already started. `global-error.tsx` stays English and has no chrome.

## Alternatives considered

- **One `[locale]` tree with English rewritten to `/en/...` in the proxy.** One set of route files and a soft change of language. Rejected: Next tags a page by the rewritten address, so `revalidatePath("/about")` refreshes nothing, and `/en/about` appears as a duplicate of `/about`.
- **One optional catch-all route.** No second tree, and both revalidation paths work. Rejected: one file would dispatch every page and its metadata, and the layout's parameter would be the whole path, so the header would be rebuilt on every navigation.
- **Chrome over the HTTP loopback, as page bodies.** One way to read everything. Rejected: one more request per page view from the server's own address, against the public rate limit, for data with no session.
- **Chrome words passed as props from the layout.** No context. Rejected: the 404, the error page and the dialogs are not children a layout can hand props to.
- **The mark inside each section (`hero.servedLocale`).** A section would carry its own language. Rejected: the stored shape and the served shape would differ, and a component that spreads a section would pass the mark along.

## References

- [ADR-0045](0045-cms-managed-localization.md), [ADR-0046](0046-chrome-and-seo-as-cms-sections.md), [ADR-0010](0010-bff-via-http-loopback-for-rsc.md).
- [`apps/marketing/README.md`](../../apps/marketing/README.md) — how a component reads the language, the links and the words, and how to add a word or a page.
- [`docs/runbooks/site-chrome-seed.md`](../runbooks/site-chrome-seed.md) — the Ukrainian chrome and the English words behind it.
- `apps/marketing/src/app/{(en),[locale]}`, `apps/marketing/src/lib/{site,routes,seo}`, `apps/marketing/eslint.config.mjs`; `packages/contracts/src/entities/cms/pages/served-locales.schema.ts`; `packages/api-server/src/endpoints/cms/pages/{served-sections,image-cleanup}.ts`.
