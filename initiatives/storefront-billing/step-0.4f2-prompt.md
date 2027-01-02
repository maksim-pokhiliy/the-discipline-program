# Step 0.4f2 — the marketing site in two languages (storefront-billing P0.4f2)

Invoke the `/feature` skill with everything below as its argument (calibre: **full**) and
run its pipeline: research → design and plan (STOP at the plan gate and report to the
PLANNER session that spawned you, not the repository owner) → implement → internal review
with its one fix pass → a committed local branch. Nothing is pushed and no pull request is
opened by you or by any agent under you: the run ends on the local commit, and the planner
publishes on the owner's go-ahead. This file is skill INPUT, not a plan override; where it
pins a live-verified fact, trust it over guessing, and verify anchors against the tree.

## Amendments of 2027-01-01 (the planner; they outrank everything below where they differ)

The text below was written on 2026-12-09 and 2026-12-16 for the owner's machine. It stands
as the request, with these corrections.

- **Where it runs.** A cloud container with 4 cores and 15 GB, no other session in it. The
  branch is `claude/project-thread-xkf2xi`, cut from `main` at `fb35644d`; it takes the place
  of `feat/storefront-billing-marketing-locales`. The resource fence (`systemd-run`, WSL) does
  not apply. What applies: `--maxWorkers=2` on every test run, heavy commands one at a time
  (a build never beside a test run), every command in the foreground. The planner launches
  every stage agent himself and commits what they leave.
- **The database.** PostgreSQL 16 of the container on `127.0.0.1:5460`
  (`postgres`/`postgres`), databases `tdp` and `tdp_test`, migrated by `pnpm db:deploy`. It is
  a sandbox of this run; there is no container to make or remove. The owner's stack is on his
  machine and nobody touches it from here.
- **The facts hold.** `apps/marketing`, `packages/contracts/src/entities/cms`, the CMS
  endpoints and mappers of the api-server and its `scripts/` are byte for byte what they were
  at `645f7c462`. What changed beside them: the fonts are on `main` (#490), with guards in
  `packages/ui/src/__tests__/` (the swap surface, the floor of the display line height);
  `packages/ui/src/components/error-pages/global-error-page-content.tsx` names no font family
  of its own any more; `.dependency-cruiser.cjs` has new Billing rules; the rate limiter has
  one more tier. Node and pnpm of the container: `export PATH=/opt/node22/bin:$PATH`.
- **Three pull requests are open and not on `main`:** #541, #547 and #548 (buying without an
  account, the platform in Ukrainian, the letter of the contact form). This step neither needs
  them nor waits for them, and the merges may come in any order. They move `localeCodeSchema`
  and the constants of a code from `cms/locale` to `@repo/contracts/common` (`cms/locale`
  exports them as before), add `docs/adr/0047-*`, and edit `docs/BOUNDED-CONTEXTS.md`,
  `packages/ui/src/components/{login-form,toast}` and
  `packages/api-server/src/endpoints/cms/contact/inbound.ts`. So: import the locale code from
  `@repo/contracts/cms/locale`; a new ADR, if one is needed, is 0048; keep an edit of
  `docs/BOUNDED-CONTEXTS.md` to the sentences that become false.
- **What is sold here next (D-33).** The purchase will stand in the program's dialog of this
  site (step 2.2) and speaks the language of the page. Nothing of it is built here. A client
  component of the site has to be able to read the page's language and its chrome strings in
  one documented way, because 2.2 will lean on it.
- **The drawing.** The planner read the canvas «Storefront UK» at version
  `1798559210-121b` and wrote what it shows into `.feature-dev/<ts>/canvas-notes.md`. It is
  the source for the looks; where it differs from `design-0.4.md` or from a ruling here, the
  ruling wins. The existing components and the theme of the project stand above the canvas's
  inline styles: the pill, the icon button, the alert, the text field and the dialog are those
  the site has today.
- **R17 — the share image (SB-126) rides here.** The default share image
  (`lib/seo/seo.ts`) and the fallback cover of an article
  (`modules/blog-article/sections/hero`) point at a file that exists
  (`/images/pages/home/hero.png`), and every page that sets its own Open Graph block keeps the
  image, which today's pages lose by setting the block without it. The founder's name in the
  structured data (SB-127) is the owner's fact and stays as it is.
- **The seed (R15).** Dev Neon cannot be reached from the container. You run the script on the
  container's database; the planner gives the owner the command for his local stack, and
  production gets it with the release, on his word.
- **Writing.** The word of the owner's canon that is banned stays out of every file (see the
  rules file). No signature lines. The checklist you propose is for the owner's own machine
  (`task stack:up`, `pnpm --filter marketing dev`, port 4710; the admin is 4712).

## Mission

The coach's acquiring application needs a Ukrainian version of the site (D-12). Since 0.4a
to 0.4d the CMS holds every page section per language, a locale catalog and the site chrome
as the `site` pseudo-page, and the coach can translate all of it in the admin. The public
site shows none of that: it serves English on six routes, its menu, footer, lead form and
error pages are English text in code, and no route answers under `/uk`. This step makes the
site read a language from the URL and render every page in it.

One delivery branch, these deliverables:

1. Every enabled language served under `/{code}/…`, English on today's unprefixed URLs, with
   `html lang` set to the page's language and a 404 for a disabled or unknown code.
2. The language switch in the header (`design-0.4.md`, A1).
3. The site chrome read from the `site` sections in-process: menu, footer (with the new
   `originLabel`), lead form, the 404 page and the error page, each with its English default
   as the fallback.
4. Page metadata from each page's `seo` section; the retired `PAGE_SEO` and the chrome
   strings of `SEO_CONFIG` deleted after a parity check.
5. Internal links that keep the visitor in the page's language; `lang="en"` on every section
   and product card that falls back to English on a page of another language.
6. The program grid's four labels read from the CMS on both pages that show the grid.
7. Stable keys for the Journey and FAQ lists, and incomplete FAQ items kept out of the
   structured data.
8. An image of a page section is not deleted while a row of any language still names it.
9. A `marketing` vitest project with route-module tests of the public reads and the
   revalidation route, and the route-module test the admin pages GET still lacks.
10. A seed script that writes the designer's Ukrainian chrome copy and the English values of
    the new and missing fields, which the planner runs at delivery.

Not yours: the offer page, its footer link and the dialog's offer line; the product photo;
prices and periods per language (`narrowSymbol`); the `hreflang` link tags and the sitemap
per language; the A5 card and dialog changes (all 0.4g). The preview of a disabled language,
any change to what is cached or revalidated, the revalidation route's hardening (0.4f3). The
fonts (0.4f1, on its own branch: if it has merged when you start, `main` carries Inter and
Science Gothic; if it has not, this branch renders Ukrainian in a system face, which is
expected here. The header's numbers in R6 are Inter's either way). A `/uk/blog`: the blog
stays English.

## Read before planning

- `initiatives/storefront-billing/design-0.4.md`: "Rulings on the handoff" and "Round 3"
  at the top; A1 (with its round-3 notes), A3, A6; "Schema changes the steps need"; the
  copy tables Menu, Footer, Programs and the program dialog (the four existing labels
  only), Lead form, Error pages, Contact page form; "How this maps onto 0.4f and 0.4g";
  in the round-3 handoff at the end, Part 1 (d) and Part 2. It is the design source. The
  canvas itself is not yours to open.
- `initiatives/storefront-billing/decisions.md`: D-21 and D-24 whole.
- `docs/adr/0045-cms-managed-localization.md`, `docs/adr/0046-chrome-and-seo-as-cms-sections.md`,
  `docs/adr/0010-*` (the pages read the CMS over HTTP loopback).
- `initiatives/storefront-billing/deferred.md` rows SB-25, SB-59, SB-65, SB-67, SB-68, SB-73,
  SB-89, SB-90, SB-92, SB-97, SB-114, SB-122, and for what is NOT yours SB-53, SB-57, SB-69,
  SB-85, SB-106, SB-116.
- `apps/marketing/**` whole (about 3,500 lines): the routes, `src/proxy.ts`, the layout
  components, `src/lib/seo/**`, `src/lib/api/**`, the modules and the shared UI components.
- `packages/api-server/src/endpoints/cms/pages/{public,page-sections,section-translation}.ts`,
  `endpoints/cms/locale/{public,locale-access}.ts`, `endpoints/cms/blog/public.ts`,
  `endpoints/cms/product/served-products.ts`; `packages/api-server/scripts/script-cli.ts`,
  `script-target-guard.ts` and one script built on them (`legacy-users-import.ts`) with its
  runbook under `docs/runbooks/`.
- `packages/contracts/src/entities/cms/pages/**` and `cms/locale/**`.
- `packages/ui/src/components/error-pages/**`; `packages/api-client/src/server.ts`;
  `packages/api-routes/src/rate-limit/**`.
- `apps/admin/src/modules/pages/config/site-section-fields.ts`,
  `apps/admin/src/modules/pages/components/sections/personal-section-form.tsx`,
  `components/section-field/section-image-field.tsx`,
  `apps/admin/src/app/api/admin/pages/[slug]/**`.
- The root `vitest.config.ts`, `.dependency-cruiser.*` (the rule `marketing-only-cms-backend`
  and what `@repo/ui` may import), `packages/eslint-config/**`, `.husky/*`, `turbo.json`.
- `docs/planner-discipline.md`, `docs/runbooks/local-stack.md`,
  `~/.claude/skills/_shared/rules.md` (the manifesto).

## Live-verified facts (read from the tree on 2026-12-09 at `645f7c462`)

- **Routes.** `apps/marketing/src/app/` holds `page.tsx`, `about`, `blog`, `blog/[slug]`,
  `contact`, `faq`, `storefront`, plus `layout.tsx` (`<html lang="en">`), `not-found.tsx`,
  `error.tsx`, `global-error.tsx`, `loading.tsx` (the visible text "Loading page..."),
  `robots.ts`, `sitemap.ts`, and `api/{health,ready,version,revalidate,public/**}`. There is
  no `offer` route. `src/proxy.ts` sets the CSP on every non-API path.
- **Rendering.** Five pages export `revalidate = 300` and the two blog pages
  `dynamic = "force-dynamic"`, but every page reads through `serverApi`
  (`createNextServerClient`: `cache: "no-store"` and `cookies()`), so every page renders per
  request today (ADR-0045, "every marketing page renders dynamically").
- **Reads.** `src/lib/api/endpoints/pages.ts` calls `/api/public/pages/{slug}` with no
  `locale`. The route `api/public/pages/[pageSlug]/route.ts` already takes `?locale=`
  (`localeQuerySchema`, default `en`) and maps each slug to a reader and a response schema in
  `PAGE_HANDLERS`, typed `{ fetch: (locale) => Promise<unknown>; schema: ZodType }`.
  `cmsPagesPublicApi` has a reader per page, `getSitePage` included, each calling
  `assertPublicLocale` first (a `NotFoundError` for a disabled or unknown code).
  `cmsLocalePublicApi.getEnabledLocales()` returns `{ code, name }[]` in catalog order.
- **The fallback is invisible to the caller.** `readSections` picks a section from the
  locale's row, then from the English row, and returns the data alone: nothing in a response
  says which language a section came from. `readServedProducts(locale)` likewise returns a
  product from its live translation or in English with no mark.
- **The chrome is code.** `src/lib/config/navigation.ts` holds the six header links with
  English text and an empty `footerLinks`; `header/navigation.tsx` has
  `aria-label="Marketing"`; `header/nav-link-button.tsx` gives every nav link 32 px of side
  padding (`px: 4`) at every width (read 2026-12-16); `header/drawer.tsx` has "Open menu" and "Close menu";
  `footer/index.tsx` builds "© {year} {siteName}. All rights reserved. Created in Ukraine."
  and takes `tagline` and `subcopy` from `SEO_CONFIG`; `ui/lead-form-modal.tsx` holds its
  English strings as literals ("Get started", "Name", "Send", "Sending…" and the rest); `not-found.tsx` and `error.tsx` render `@repo/ui/error-pages` components
  whose texts are literals with one `homeLabel` prop (`packages/ui` may not import contracts).
- **The four grid labels.** `storefront-programs-preview` falls back to "Free", "Learn more",
  "Close", "Get started"; the storefront grid to "Free", "Close", "Get started" and never
  passes `cardActionLabel`, so `ProductCard`'s own default "Learn More" shows. The English
  rows of `storefront:grid` and `home:storefront` on production carry none of the four
  (SB-114).
- **Links.** Section links are stored unprefixed (`buttonHref: "/storefront"`) and rendered
  as stored in `FullscreenSection`, `CTASection`, the programs preview and the navigation;
  `useProductModal` pushes `${basePath}?program=…` with `basePath` `"/"` or `"/storefront"`.
  `marketingPagePath(slug, locale)` in `@repo/contracts/cms/pages` builds a page's path per
  language (`/about`, `/uk/about`, `/uk`).
- **SEO.** Each page's `metadata` reads `PAGE_SEO` (title, description, keywords) and
  `SEO_CONFIG`; every public response already carries `seo: { title?, description? } | null`,
  which nothing reads. `SECTION_DEFAULTS` holds the seven `seo` defaults and the four `site`
  defaults, and no keywords.
- **The footer schema.** `siteFooterSchema` is `tagline`, `subcopy`, `rightsLabel`; the same
  three are in `SECTION_DEFAULTS`, in `SECTION_FIELD_KINDS` (all `WORD`) and in the admin's
  `footerFields` (`site-section-fields.ts`, typed `satisfies FieldsOf<typeof siteFooterSchema>`).
- **Lists.** Every list item schema has an `id` since 0.4d3b. `about/sections/journey` keys
  by `item.year`, `faq/sections/faq` by `item.question`; `modules/faq/index.tsx` passes every
  item to the FAQ structured data with `?? ""`.
- **The image delete.** `personal-section-form.tsx` passes `onRemoveImage={deleteImage.mutate}`
  to `SectionImageField`, which calls it the moment the image is removed from the field,
  before any save; it is the only page-section Blob delete.
- **Locale codes.** `^[a-z]{2,3}$`; `RESERVED_LOCALE_CODES` is `["api", "faq"]`.
- **Tests.** The root `vitest.config.ts` has projects for the packages, `platform` and
  `admin` (each with an `@app` alias, jsdom, a setup file) and none for `apps/marketing`,
  which has no test file. CI's `Tests` job runs the root suite.
- **The rate limiter** keys by client IP, so a server-side fetch of a public route spends
  the bucket of the server's own address (SB-68).

## Rulings this step is built on (planner 2026-12-09; the owner accepted the contour the same day; R6, R9 and the tests amended 2026-12-16 after design round 3)

- **R1 — the URL is the language.** English keeps every URL it has today, byte for byte;
  another enabled language lives under `/{code}/…` for the home, storefront, about, contact
  and FAQ pages. A code that is disabled, unknown or malformed answers the site's 404, as
  does `/{code}/blog` and anything under it. `html lang` is the page's code. One set of page
  modules serves every language: no page file is copied per language. Bring the routing
  mechanism to the gate with its proof on the installed `next`, and say what it does to the
  admin's revalidation by concrete pathname (ADR-0046, decision 5: `/about` and `/uk/about`
  must both stay addressable by `revalidatePath(path)` with no type). Rationale: D-21.
- **R2 — nothing gets more cached.** Every page renders per request after this step as it
  does today. What is cached and what an admin save revalidates is 0.4f3 (SB-57, SB-106); a
  page cached here would serve stale translations with nothing to refresh it.
- **R3 — the chrome and the language list are read in-process.** The layout reads
  `getSitePage(locale)` and `getEnabledLocales()` through the CMS server API, never over HTTP
  (SB-68). The page bodies keep reading over the loopback route, now with the page's locale
  (ADR-0010). The in-process consumer never mutates `SECTION_DEFAULTS`, `EMPTY_SECTION_DATA`
  or what a reader returns: say at the gate how that is made impossible, not just avoided.
- **R4 — every chrome string has its English default behind it.** A `site` section that is
  `null`, or a field a served section lacks, shows the value of `SECTION_DEFAULTS`, read from
  that constant and written nowhere else (ADR-0046, decision 4; the grep gate below). The
  four grid labels have no entry there, so their English fallbacks live in one constant of
  the marketing app, with the designer's wording: "Free", "Learn More", "Close", "Get
  started", the same on both pages that show the grid.
- **R5 — English on a page of another language says so.** On a page whose language is not
  English, a section served from the English row or from a default carries `lang="en"` on
  its root element, and a product card whose product is served in English carries it too.
  That needs the readers to say where each section and each product came from: bring the
  response shape to the gate with every consumer of the changed contract listed (route
  schemas, marketing endpoints, tests, anything in the platform or the admin that parses
  them). A page in English carries no such attribute anywhere.
- **R6 — the switch is A1, whole.** Built from the enabled languages, their typed names the
  only visible text; no switch with one language; one button in the header at every width
  (from 900 px the pill with the globe, the name from 1280 px and a chevron; below 900 px a
  globe icon button left of the menu button). The header's numbers are the designer's,
  measured with Inter and the Ukrainian menu (`design-0.4.md`, the round-3 handoff, Part 1
  (d)): the nav links get 16 px of side padding from 900 px and 32 px from 1200 px (today
  `nav-link-button.tsx` has 32 px at every width); the button without the name is 72 px
  wide; the name never wraps and is cut with an ellipsis at 104 px, the list and the
  accessible name carrying it whole. Each width is one named constant. A disclosure with real links, `aria-expanded`,
  `aria-controls`, `aria-current="true"` and a check on the current language, closed by
  Escape, an outside click and the opening of the drawer; `lang` and `hreflang` on each link;
  the accessible name from `languageSwitchLabel` as A1 gives it, switching at 1280 px with
  the visible name. Switching keeps the page and
  its query; from a blog page it leads to the chosen language's home page (owner, SB-116).
- **R7 — the footer is A3 without the offer link.** "© {year} {siteName}. {rightsLabel}
  {originLabel}", the origin statement in its own non-wrapping span and never absent, the
  rows stacked and centered below 900 px. `originLabel` is a new word of `site:footer`:
  schema, default ("Created in Ukraine."), field kind, the admin's footer form (its label is
  yours to propose at the gate). The offer link and `footerLinks` wait for 0.4g.
- **R8 — the 404 and the error page speak the page's language.** Under `/uk/…` the 404 shows
  the Ukrainian chrome, `notFoundTitle` and a home link to `/uk`; the error page shows
  `errorGlyph`, `errorTitle`, `errorIdLabel`, `retryLabel`, `homeLabel`. The glyph "404", the
  year and the site name stay in code. `global-error.tsx` stays English (ADR-0046). The
  shared components keep working for the admin and the platform unchanged.
- **R9 — no English text written in code reaches a visitor of `/uk`.** New strings:
  `originLabel`, and the three of design round 3, final and placed by the designer
  (`design-0.4.md`, "Round 3" and the copy tables): `site:navigation.loadingLabel`
  ("Loading…"), `contact:form.nameRequiredMessage` ("Name is required") and
  `contact:form.messageRequiredMessage` ("Message is required"). If a schema of today cannot
  hold a field where the designer put it, say so at the gate with your placement. The
  loading state of `loading.tsx` loses its visible words: the 20 px spinner alone, in a
  status region named by the loading label, the spinner decorative and still turning under
  `prefers-reduced-motion`. A required field of the contact page form left empty shows its
  line under the field, as the lead form does. The message field of both forms shows a
  counter in its helper line from 1,800 characters ("1 950 / 2 000": the count and the
  limit, digits only, grouped for the page's language by `Intl.NumberFormat`); it needs no
  string. A paste longer than the limit is cut by the field at 2,000 characters and the
  counter then stands at the limit ("2 000 / 2 000"): that full counter is the design's only
  sign of the cut, as the canvas prototype has it, and no message is added for it.
  Decided with no new string: the X button of the program dialog and of the lead form is
  named by the section's `modalDismissLabel` (the shared `BaseModal` takes the name as a prop
  and keeps its default for the admin and the platform); a form whose request fails shows its
  section's `errorMessage`, never the server's text; the fields of both forms stop at the
  contract's limits, so no over-limit message can show; the missing-contact message of both
  forms is `site:leadForm.contactRequiredMessage`. If you find another English literal a
  visitor of `/uk` would read, list it at the gate with its file and line; add no field for it.
- **R10 — a link stays in the visitor's language.** One rule, in one place, applied wherever
  the site renders a stored or coded internal link: an internal path gets the page's prefix
  (`/storefront` to `/uk/storefront`, `/` to `/uk`), its query and hash kept; an external
  URL, `mailto:`, `tel:` and a bare hash are untouched; a path into the English-only blog is
  left unprefixed. The logo, the menu, the section buttons, the 404's home link and the
  program dialog's own URL all follow it. Rationale: SB-89; the coach never edits a link per
  language (D-24).
- **R11 — metadata comes from the CMS.** Each page's title and description come from its
  `seo` section in the page's language, with the `SECTION_DEFAULTS` entry behind it; the
  Open Graph URL is the page's own. Keywords go: the CMS has no such field (ADR-0046).
  Before `PAGE_SEO` and the chrome strings of `SEO_CONFIG` are deleted, compare each with
  its `SECTION_DEFAULTS` counterpart and put the table in your final report (SB-73: a step
  task, never a committed test that repeats the strings). `SEO_CONFIG` keeps what is not a
  string of the CMS (the site name, the URLs, the organization). The `hreflang` link tags
  and the sitemap are 0.4g.
- **R12 — lists.** Journey and FAQ items are keyed by `id`, by index when a stored item has
  none; a FAQ item without both a question and an answer is left out of the structured data
  (SB-67).
- **R13 — an image outlives its last reference.** Removing an image in the English Personal
  form must not delete a file that a row of any language still names, and must not delete it
  before the save that drops it. Bring the mechanism to the gate with your recommendation;
  SB-90's rewrite of every language's shared values on an English save is NOT this step.
- **R14 — the tests.** A `marketing` project in the root `vitest.config.ts` after the pattern
  of `admin`. Route-module tests that import the route files: the public pages route (the
  `locale` query, a 404 for a disabled language, a 400 for a malformed code, and the
  reader-to-schema pairing made a compile-time fact by a typed helper, SB-59), the
  revalidation route as it stands, and in `apps/admin` the pages GET with `?locale=`. Then
  what this step builds: the routing table, the link rule, the switch, the fallback mark,
  the footer line, the list keys.
- **R15 — the seed.** A script under `packages/api-server/scripts/`, built on the scripts'
  own CLI and target guard as its siblings are (a dry run by default; a write only with
  `--write` and the expected host, database and plan digest stated), safe to run twice, with
  a short runbook under `docs/runbooks/`. It creates `uk` («Українська») disabled when it is absent
  and never enables a language; makes sure the English `site` rows exist as the scaffold
  would write them; fills, in English, `site:footer.originLabel`, the three strings of R9 and the four grid
  labels of `storefront:grid` and `home:storefront` where they are empty, before any
  Ukrainian word is written (a word with no English counterpart is skipped by D-24's
  completeness check); writes the Ukrainian values
  of `design-0.4.md` (Menu, Footer, Lead form, Error pages, the strings of R9, the four grid labels on both
  sections) through the server's own section write, so D-24's rules decide what goes live.
  It never overwrites a word that already holds a value: it reports each one it skipped.
  The offer strings of the copy tables are 0.4g's. The planner runs it on dev and production
  at delivery; you run it on your own database only.
- **R16 — SB-85 is not built.** The blog has no page in another language, so no reader of a
  translated `blog:related` exists to build. The planner moves the row to SB-116.

## Scope fence

- **Touch:** `apps/marketing/**`; the root `vitest.config.ts` (one project added);
  `packages/contracts/src/entities/cms/pages/**` and `cms/product/**` where R5, R7, R9 and
  R10 need them (a new string is a schema field, a default and a word of the section); `packages/api-server/src/endpoints/cms/{pages,product}/**` and
  `mappers/cms/**` for R5, `packages/api-server/scripts/**` and one new file under
  `docs/runbooks/` for R15;
  `packages/ui/src/components/error-pages/**` for R8 and
  `packages/ui/src/components/modal/**` for R9;
  `apps/admin/src/modules/pages/**` for R7, R9 and R13 (every new field has its editor row), the admin route test of R14 beside its
  route; `docs/adr/0045-*.md`, `docs/adr/0046-*.md`, `docs/BOUNDED-CONTEXTS.md` and
  `apps/marketing/README.md` where a sentence becomes false. A direct consumer of a granted
  change (an importing test, a barrel, a fixture) may change with it, recorded as a `fence`
  deviation in your report.
- **Do NOT touch:** `packages/api-server/prisma/**` (this step needs no migration; if you
  find it does, stop at the gate); `packages/mui/**` and anything the fonts branch changed;
  `apps/platform/**`; the blog reader's behaviour; `apps/marketing/src/app/api/revalidate/**`
  beyond importing it in a test; `.github/**`, lockfiles, `pnpm-workspace.yaml` (no new
  dependency: no i18n library, D-21); `initiatives/**`, `CLAUDE.md`; any `.env*` file.
- **Secrets.** Never read `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`;
  never print an env value.

## Sacred (charter)

The iOS wire contract (`/api/v1/*`, untouched) · production data (you write to none; the
seed's production run is the planner's) · every existing English URL · dep-cruiser context
rules (`marketing-only-cms-backend`; `@repo/ui` imports no contracts).

## Acceptance gates (verify yourself at your final HEAD)

- Vitest, fenced, one at a time: `--project marketing`, `--project admin`, `--project ui`,
  `--project contracts`, `--project api-routes`, each with `--maxWorkers=2`; the api-server
  suite, serial, against your own throwaway database (below).
- `pnpm check-types`, `pnpm lint` on the clean committed tree, `pnpm dep:check`,
  `pnpm format:check`; then the pre-push gate of this repository: `pnpm dep:check`, then
  `pnpm exec turbo run lint check-types --filter="...[origin/main]" --concurrency=1`.
- The marketing and admin builds, fenced, one at a time.
- **The routing table, taken from a running production build** (below): for `/`, `/about`,
  `/storefront`, `/contact`, `/faq`, `/blog`, a blog article, `/uk`, `/uk/about`,
  `/uk/storefront?program=<slug>`, `/uk/contact`, `/uk/faq`, `/uk/blog`, `/xx`, `/uk/nope`,
  `/nope`, and `/uk` with the language disabled: the status, `html lang`, the title, and
  whether the menu is Ukrainian. Then one page of `uk` with one section translated and one
  not: which roots carry `lang="en"`.
- Grep gates: no multi-word string of `SECTION_DEFAULTS` appears as a literal in any `*.ts`
  or `*.tsx` under `apps/marketing/src` (tests excluded); `PAGE_SEO`, `MARKETING_NAVIGATION`
  and `Created in Ukraine` have no hit under `apps/` outside tests; no `href="/"` or
  `href: "/` literal is rendered in `apps/marketing/src` without passing the rule of R10
  (say how you checked).
- Tests that must exist, each shown red under a named mutant: an English URL unchanged while
  `uk` is enabled; a disabled language is a 404; the link rule (internal prefixed, external
  and blog untouched, query kept); the switch absent with one language and its links right
  with two; `lang="en"` on a fallen-back section and absent on an English page; the origin
  statement present when the stored footer lacks the field; the seed run twice changes
  nothing the second time and never overwrites a stored word; a contact page form in `uk`
  with its required fields empty and its request failed shows no English text; the loading
  state has no visible text and a status region named by the section's label; the message
  counter is absent at 1,799 characters and present at 1,800, in the page's grouping; a
  paste of 2,001 characters leaves 2,000 in the field with the counter at the limit, in
  both forms.
- The branch's file list holds no file under `initiatives/`, no `CLAUDE.md`, no
  `.feature-dev/`.
- Propose in your final report the owner's hand checklist (where, then what to see; about
  ten items), for a local stack with `uk` enabled and the seed applied.

## Databases and the one server

- **Your database is your own.** A throwaway Postgres container on a port of your choice
  (not 5460, where the owner's local stack `tdp-platform-db` runs, and not 5432, which is
  another project's Postgres: never touch either container), migrated by `pnpm db:deploy` with the URL in the
  command's environment; the api-server suite runs against it
  (`DATABASE_URL=<your test url> pnpm --filter @repo/api-server test`, serial). Remove the
  container and its volume before your final report.
- **One server is allowed, for the routing table only:** the production build of the
  marketing app (`next start`) on a spare loopback port (not 4710 to 4713), inside the
  fence, against your own database, with every variable it needs given in the command's
  environment. Bring the variable list to the gate. Kill it when the table is taken and show
  that nothing listens on the port. No `next dev`, no other server, nothing in the owner's
  ports.

## Standing constraints

- The repository is PUBLIC: no secrets, no athlete data, no production rows in any committed
  file. The Ukrainian copy of `design-0.4.md` is public text and may be committed.
- No comments in code; delete comments in regions you edit.
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's
  palette; no px dimensions in flex or card sizing; MUI floating labels in forms.
- Commitlint: lowercase subject, body lines at most 100 characters, long bodies through
  `git commit -F`; never `--no-verify`; no signatures or attribution lines anywhere; no
  Cyrillic in any command that contains `git commit` or `gh pr` (Ukrainian text lives in
  files, never in a command line).
- Branch `feat/storefront-billing-marketing-locales` from `main`. The repository
  squash-merges, so never stack this branch on another, the fonts branch included. You push
  nothing and open no pull request.
- A cross-package change that leaves an intermediate tree red is one commit with a per-layer
  body, never a bypassed hook (`docs/planner-discipline.md`, (e)).
- The implement agents write and you commit each checkpoint they leave before your next
  spawn, then re-verify file presence after every subagent round; you never write code
  yourself to have something to commit. Nothing of value sits uncommitted while any subagent
  may still be alive. When you have nothing to do but wait for a sub-agent, end your turn
  with a one-line interim report (branch, HEAD, dirty or clean, which sub-agent runs); the
  planner resumes you, and that pause is never the end of the run.
- Each helper returns its whole report as its last message, never as a report file.
- Resource fence (WSL): every heavy command inside `systemd-run --user --scope -q
--slice=heavy.slice -p MemoryMax=3G -p MemorySwapMax=1G -- <cmd>`, builds with
  `NODE_OPTIONS=--max-old-space-size=2048` in the caller's environment, vitest
  `--maxWorkers=2` on the command line, turbo `--concurrency=1`, one heavy command at a
  time, `SKIP_ENV_VALIDATION=1` on test and build commands. The run is stock: no cap on your
  internal fan-out beyond the skill's own.
- End every turn declaring where you left the tree (branch, clean or dirty, last commit).

## Plan-gate report

Bring, each with your recommendation and never as an option list: the routing mechanism and
its proof (R1), with the file tree of `src/app` after the change; how the layout gets the
chrome and the language list and how the client components (the drawer, the lead form, the
error page, the switch) receive their strings (R3, R4, R8); the changed response shapes and
every consumer (R5); the link rule's home and signature and the list of call sites (R10);
the image mechanism (R13); the seed's inputs, its write path and its report (R15); the test
files with their describe blocks and the mutants (R14); the variables of the one server; the
English literals a visitor of `/uk` would still read (R9); what your research found that
this file gets wrong. The artifacts carry no code: paths, signatures, strings and criteria
in prose, a declaration at most.
