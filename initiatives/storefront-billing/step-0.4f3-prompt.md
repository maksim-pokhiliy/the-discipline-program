# Step 0.4f3 — looking at a language before it is public (storefront-billing P0.4f3)

Invoke the `/feature` skill with everything below as its argument (calibre: **full**).
In a cloud container the planner starts every stage agent himself: research, design and plan,
the contract, the spec tests, the implementation, the reviews. The run ends on a local commit;
nothing is pushed and no pull request is opened by any agent. This file is skill INPUT; where
it pins a fact read from the tree, trust it over guessing and verify the anchor.

## Amendments after the research (the planner, 2027-01-02; they outrank what follows where they differ)

The research is `.feature-dev/1798896060/research.md`. What it corrected:

- **Three copies of the secret check, not two.** The admin's retention cron has its own
  (`apps/admin/src/app/api/cron/retention/route.ts`) and no test. R11 covers all three, and
  the retention route gets the test it lacks. The answers of the cron routes do not change.
- **Granted besides the fence:** `turbo.json`, one name in `globalEnv` beside `CRON_SECRET`;
  `docs/adr/0046-*`, whose decision 5 describes the check of today.
- **A 404 is an empty document until the scripts run** (Next 16, today's behaviour of every
  404 of the site), so the strip and the exit of a 404 page appear with the rest of it.
  `global-error.tsx` stands outside both layouts and gets no strip. Neither is a defect.
- **The strip over an open menu or dialog is seen, and is not reached by the keyboard** while
  the modal is open: that is what a modal means. Escape closes it.
- **The layout is not rendered again on a walk inside one language,** so a preview that has
  ended or a language that was switched on meanwhile changes the strip at the next full load.
  The pages themselves follow the proof at every request. The exit works either way.
- **The limiter does nothing without its Redis,** so "over the limit" is proven by a test, not
  by the walk.
- **A sign-in that has run out:** the admin's login sends a person who came with a
  `callbackUrl` to `/admin`, an address that does not exist there (an old defect, it goes to
  the ledger and is not repaired here). Choose a way for R9 that does not run into it.
- **Local checks hide a fault:** `localhost` with two ports is one site to a browser. The walk
  runs the admin on `127.0.0.1` and the site on `localhost`.
- **SB-211** (what the public reads cost) is not decided here, whatever its row says.

## Mission

The coach translates the site in the admin while the language is switched off, and today a
language that is off is a 404 on the site (ADR-0045), so the first look at his translation is
the public one. This step lets him open the site in a language that is off, from the row of
that language in the admin, while every visitor still gets the 404 (SB-53). The same step
takes the secret the admin and the site share out of the addresses it travels in today and
puts a limit on the route that checks it (SB-69), because the preview leans on that secret.

One delivery branch, these deliverables:

1. The link **Preview** in the Translation column of the admin's Languages table.
2. An admin server route behind it, which sends the signed-in admin's browser to the site
   with a proof the site accepts. The shared secret never reaches the browser.
3. The site's entry to the preview, and the preview itself: with a valid proof the site serves
   that one disabled language exactly as it will once the language is on.
4. The strip on the site, and the way out of the preview.
5. `GET /api/revalidate`: the secret in a header, a rate limit, a comparison that tells
   nothing about the length of the secret. Its one caller, the admin's section save, with it.
6. The documents that become false, and the line in `docs/DEPLOY.md` on the one shared
   variable.

Not yours: switching any language on; the texts of any language; what is cached (every page
renders per request, ADR-0048, so SB-57 and SB-106 have no effect to repair and stay in the
ledger); the offer page, prices per language, `hreflang` and the sitemap (0.4g); a preview of
unsaved text, of a draft section or of an unpublished article or product; a preview in the
platform or in the iOS application; the purchase dialog (2.2).

## Read before planning

- `initiatives/storefront-billing/design-small-questions-answer.md`, section 2 and the
  planner's calls above it: the design source, whole. The canvas itself is not yours to open.
- `initiatives/storefront-billing/deferred.md`, rows SB-53, SB-57, SB-69, SB-106, SB-211 to
  SB-229; `decisions.md`, D-21 and D-24.
- `docs/adr/0045-cms-managed-localization.md`, `0046-*`, `0048-*`, `0010-*`;
  `apps/marketing/README.md`; `docs/BOUNDED-CONTEXTS.md` section 2; `docs/DEPLOY.md`.
- `apps/marketing/src/**`: the two route trees, `proxy.ts`, `lib/site/**`, `lib/routes/**`,
  `lib/api/**`, `lib/components/layout/**` (the header, its drawer, the switch, the skip link),
  `lib/seo/**`, `app/api/**`, `test/**`.
- `packages/api-server/src/endpoints/cms/locale/**` and `cms/pages/public.ts`, and every other
  reader that calls `assertPublicLocale`; `packages/contracts/src/entities/cms/{locale,pages}`.
- `packages/api-client/src/server.ts`; `packages/api-routes/src/{csp,cron-secret}.ts` and
  `rate-limit/**`; `packages/env/src/base.ts`; `packages/shared/src/sentry/address-secrets*`.
- `apps/admin/src/modules/languages/**`, `apps/admin/src/app/api/admin/locales/**`,
  `apps/admin/src/app/api/admin/pages/[slug]/sections/**`, `apps/admin/src/proxy.ts` and how
  an admin page and an admin route answer somebody who is not signed in.
- `packages/mui/src/**` for the tokens the strip names, and how the apps use MUI's `Alert`,
  `Button`, `Link` and `Chip`.
- `docs/planner-discipline.md`, the plugin's `skills/_shared/rules.md` (the manifesto).

## Facts read from the tree on 2027-01-02 at `c90c9ae2`

- **Where a language is refused.** On the site, `lib/site/server/page-locale.ts`:
  `requirePageLocale` (a 404) and `resolvePageLocale` (English for the layout), both over
  `readEnabledLanguages()` (`cmsLocalePublicApi.getEnabledLocales()`, wrapped in React's
  `cache` and the read limit). `readSite` takes the list of languages of the switch from the
  same read. In the server package, `assertPublicLocale` refuses a disabled code in every
  reader of `cmsPagesPublicApi`.
- **Two ways of reading.** The chrome and the page's SEO are read in-process
  (`cmsPagesPublicApi.getSitePage`, `getPageSeo`). The page's body is read over HTTP from the
  site's own `/api/public/pages/{slug}?locale=` (ADR-0010) through `createNextServerClient`,
  which forwards the visitor's whole `Cookie` header. The address is
  `NEXT_PUBLIC_APP_URL`, or `VERCEL_URL` on a Vercel preview deployment.
- **Caching.** Both root layouts export `dynamic = "force-dynamic"`, every client request is
  `no-store`.
- **Two root layouts.** `app/(en)/layout.tsx` and `app/[locale]/layout.tsx`, both over
  `SiteShell`; a change of language is a full page load, a walk inside one language is a
  client navigation that keeps the layout.
- **The secret.** `REVALIDATE_SECRET` is `z.string().optional()` in `@repo/env/base`, read by
  the admin's section route (sends it) and the site's revalidate route (checks it). It is set
  on neither project in production, so there nothing calls the route with a valid secret and
  no transition between the old and the new form is needed.
- **Comparisons of secrets.** `packages/api-routes/src/cron-secret.ts` (`isCronAuthorized`, a
  bearer header, the same early return on length) and the one in the revalidate route.
- **Masked addresses.** `maskAddress` masks tokens in the path of `invite`, `reset-password`,
  `password-reset`, and the value of `secret=`. Whatever proof travels in an address has to be
  masked there too.
- **The CSP** has `form-action 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`,
  `upgrade-insecure-requests`. API paths are outside the proxy.
- **The catalog has one name per language,** the one the switch shows («Українська»).
  `Intl.DisplayNames(["en"], { type: "language", fallback: "none" })` gives "Ukrainian" for
  `uk` and nothing for an unknown code (run on the container's Node 22).
- **Next 16.2.6.** `draftMode().enable()` sets `__prerender_bypass` to a value that is one and
  the same for the whole build, with no language and no end of its own, `HttpOnly`,
  `SameSite=None; Secure` outside development
  (`next/dist/server/async-storage/draft-mode-provider.js`).
- **The admin** is another origin (`admin.` against the site's own host). The table is at
  `/languages`, its Translation cell is `language-translation-cell.tsx`.

## Rulings this step is built on (planner, 2027-01-02)

- **R1 — the preview shows what a visitor will see.** The owner was shown this rule with the
  card he answered. With the preview of a language on, the site behaves as if that language
  were enabled and nothing else changes: the switcher lists it in its catalog place, a part
  without a translation shows in English with `lang="en"`, the 404 and the error page speak
  it, metadata is its own, links stay in it.
- **R2 — a visitor sees nothing.** Without a valid proof every address of a disabled language
  answers exactly what it answers today, on the pages and on the public API. The list of
  languages a visitor gets never names a disabled one. A visitor's request costs no more
  database reads than today.
- **R3 — one language, a limited time.** A preview opens the one language it was asked for,
  never every disabled one, and ends by itself. Say at the gate how the proof names the
  language and its end, and how long it lives; the proof that travels in the address lives for
  a minute or so, the preview itself for a working session (propose the hours).
- **R4 — the secret stays on the servers.** The browser gets something derived from it, never
  the secret, in no address, page, header, cookie or log. What the browser gets cannot be
  altered to another language or a later end, and cannot be used against the revalidate route
  or any other user of the secret, nor the other way round.
- **R5 — `draftMode` or a proof of our own.** SB-53 names Next's draft mode. Its cookie knows
  neither the language nor an end, and the site has no prerendered page for it to bypass.
  Compare the two at the gate and recommend one; do not carry both unless each does something
  the other cannot.
- **R6 — a valid preview of a language that is on, or gone.** If the coach switches the
  language on while previewing, the strip's sentence is false: the strip goes and the site is
  the public one. If he deletes the language, its addresses are 404 again and the strip goes.
- **R7 — the strip** is the designer's, whole: the texts, the look, the order, the markup, its
  place over everything of the site including the open mobile menu and the dialogs, the header
  sticking right under it whatever the height of the strip (it grows when the text wraps). It
  stands on every page of the site while the preview is on, English pages, the blog and the
  error pages included. It names the language in English: the name by the code from
  `Intl.DisplayNames`, and the catalog's name where that gives nothing. Without a preview the
  page is byte for byte what it is today, and no height or offset of the header changes.
- **R8 — the way out.** "Exit preview" ends the preview in this browser and opens the same
  page in English (`/uk/about?x=1` to `/about?x=1`; an English page or a blog page stays where
  it is). It works before the scripts have loaded. A link that anybody can prefetch or embed
  must not end or start anything; the exit never redirects to an address outside the site.
- **R9 — what the coach sees when it cannot work.** The secret missing on either side, two
  different secrets, a proof that has ended, a language deleted or switched on since the table
  was loaded, a sign-in that has run out: the new tab never shows raw JSON or an empty page.
  Bring to the gate what it shows in each case, with the texts, in the cheapest form the two
  apps already have. A language that is already on opens as the public page.
- **R10 — search engines** never index a previewed page: say how (they cannot reach one
  without the proof; decide whether the header or the tag is needed on top).
- **R11 — the revalidate route.** The secret comes in a header (`Authorization: Bearer`, as
  the cron routes take theirs); the query form is refused. The limiter stands in front of the
  check, with the tier you propose. The comparison is over digests of a fixed length. One
  helper in `@repo/api-routes` does it for every bearer secret, the cron routes included, and
  the two copies of today go. The masking of `secret=` in the addresses stays.
- **R12 — no migration, no new dependency, no new variable.** `REVALIDATE_SECRET` becomes the
  one shared secret of the admin and the site. If a name or a second variable looks needed,
  say so at the gate instead of adding it.

## Scope fence

- **Touch:** `apps/marketing/**`; `apps/admin/src/modules/languages/**`,
  `apps/admin/src/app/api/admin/locales/**`, `apps/admin/src/app/api/admin/pages/[slug]/sections/**`,
  `apps/admin/src/app/api/cron/**` (the helper's name only); the platform's cron routes (the
  helper's name only); `packages/api-routes/**`; `packages/contracts/src/entities/cms/locale/**`
  and `cms/pages/**` where the readers need it; `packages/api-server/src/endpoints/cms/{locale,pages}/**`;
  `packages/shared/src/sentry/address-secrets*`; `packages/api-client/**` only if the forwarded
  request needs it; `docs/adr/` (0045 and 0048 where a sentence becomes false, one new ADR
  0049 if the decision deserves it), `docs/BOUNDED-CONTEXTS.md`, `docs/DEPLOY.md`,
  `apps/marketing/README.md`. A direct consumer of a granted change may change with it,
  recorded as a `fence` deviation.
- **Do NOT touch:** `packages/api-server/prisma/**`; `packages/mui/**` (the tokens exist; if
  one does not, stop at the gate); `.github/**`, lockfiles, `pnpm-workspace.yaml`;
  `initiatives/**`, `CLAUDE.md`, `.claude/**`; any `.env*` file; the iOS shim `/api/v1/*`.

## Acceptance gates (verified at the final HEAD)

- Vitest, one project at a time with `--maxWorkers=2`: `marketing`, `admin`, `api-routes`,
  `contracts`, `shared`, the api-server files of the changed readers against the container's
  test database; then the whole suite once, after the last edit.
- `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, once after the last
  edit; the marketing and admin builds.
- **A walk in a real browser over production builds of both apps**, with the same secret and
  then without it: the link, the new tab, the strip at 1280, 900, 599 and 320 px, the header
  under it at the top and after a scroll, the open mobile menu, the program dialog, a walk
  over five pages and the blog, the switch to English and back, the exit from each, the
  browser without the cookie at the same addresses.
- **The refusals, over HTTP:** no proof, a proof of another language, an altered one, an ended
  one, one signed with another secret, the shared secret itself in place of it; on the pages,
  on `/api/public/pages/*` and on `/api/public/locales`. `GET /api/revalidate` with the secret
  in the query, in the header, a wrong one of the same and of another length, over the limit.
- Grep gates: the secret's name appears in no client bundle and in no `"use client"` file; no
  English string of the strip is written twice; `isCronAuthorized` and `isSecretValid` have no
  second implementation.
- An admin save of a section shows on the English page and on every language's page at the next
  load (the plan's gate for this step).
- The branch's file list holds no file under `initiatives/`, no `CLAUDE.md`, no `.feature-dev/`.

## Where it runs

- A cloud container with 4 cores and 15 GB, no other session in it. Branch
  `claude/project-thread-xkf2xi`, cut from `main` at `c90c9ae2`. Node and pnpm:
  `export PATH=/opt/node22/bin:$PATH`.
- PostgreSQL 16 of the container on `127.0.0.1:5460` (`postgres`/`postgres`, started with
  `pg_ctlcluster 16 main start`), databases `tdp` and `tdp_test`: a sandbox of this run. The
  owner's stack is on his machine and nobody touches it from here.
- Resource budget: every test run with `--maxWorkers=2`; heavy commands strictly one at a
  time, never a build beside a test run; every command in the foreground; servers of a check
  on spare loopback ports, stopped as soon as the check is done. Stock run.

## Standing constraints

- «Никогда не добавляй комментарии в код. Удаляй существующие, если редактируешь этот участок»:
  no comments in code, and the existing ones go from a region that is edited.
- No signature or attribution lines anywhere. The word the owner's canon bans stays out of
  every file (see the rules file).
- The repository is PUBLIC: no secrets, no athlete data, no production rows. Never read
  `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`; never print an env value.
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's
  palette; no px dimensions in flex or card sizing beyond what the design names as constants.
- Commitlint: a lowercase subject, body lines of at most 100 characters; never a skip flag; no
  Cyrillic in a command that contains `git commit`.
- No agent pushes. Agents end every turn by saying where they left the tree; nothing of value
  sits uncommitted while another agent may be alive.

## Plan-gate report

Each with a recommendation and never as an option list: the proof, its form, its lifetime and
its key (R3, R4, R5), with what an attacker gets from each thing he can copy; the whole path
from the click to the page, request by request, with the cookies and their attributes measured
in a browser across two origins; how the two ways of reading learn of the preview without a
visitor's request paying for it (R2); the strip and the header's offset (R7); the exit (R8);
the table of R9 with its texts; the revalidate route and the shared helper (R11); every
consumer of a changed function; the test files with their describe blocks and mutants; what
this file gets wrong. The artifacts carry no code: paths, signatures, strings and criteria in
prose, a declaration at most.
