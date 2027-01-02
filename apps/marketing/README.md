# marketing

Public-facing landing site for The Discipline Program. Renders the home, storefront, about, contact and FAQ pages and the blog from the same Postgres tables the admin app authors, in English and in every other language the coach has enabled. No end-user auth on this surface.

## Where it runs

- **Port:** `4710`
- **Dev:** `pnpm --filter marketing dev`
- **Build:** `pnpm --filter marketing build`
- **Bundle analyze:** `pnpm analyze:marketing` (root)

## Environment

`apps/marketing/.env.local`. Validators imported at module entry: `@repo/env/base`, `@repo/env/sentry`. See the root [README — Environment Variables](../../README.md#environment-variables) and [`docs/DEPLOY.md`](../../docs/DEPLOY.md).

Required in this app:

- `DATABASE_URL` — Postgres connection string for read-only CMS queries.
- `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_MARKETING_URL` — used by HTTP loopback ([ADR 0010](../../docs/adr/0010-bff-via-http-loopback-for-rsc.md)) and cross-app links.

Optional: `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (rate limiting on contact forms), Sentry tokens, `SKIP_ENV_VALIDATION=1` (CI/build bypass), `REVALIDATE_SECRET` (the value the admin has: the preview of a disabled language and the refresh after a save do not work without it, see [`docs/DEPLOY.md`](../../docs/DEPLOY.md#the-secret-of-the-admin-and-the-site)).

## Layout

```
src/
  app/
    (en)/                 English, at the unprefixed addresses: root layout, 404, error page
      (pages)/            home, storefront, about, contact, faq, blog, blog/[slug]
    [locale]/             Every other enabled language, under /{code}: root layout, 404, error page
      (site)/layout.tsx   The guard: 404 unless the segment is an enabled language, or one this browser previews
      (site)/(pages)/     home, storefront, about, contact, faq
      (site)/[...rest]/   404 for an address no page owns
    api/                  Route handlers (CMS read endpoints, contact and lead intake, revalidation)
      preview/            The way into the preview of a disabled language
      preview/exit/       The way out of it
  modules/                One folder per page: page.ts (its definition), index.tsx, sections/
  lib/
    site/                 The language of the page, its words and its links (client and server)
    routes/               From a page definition to the exports of a route file
    components/           Layout, states (loading, 404, error), shared UI
    seo/, forms/, api/, config/, hooks/
  proxy.ts                Next.js proxy (sets the CSP header; no auth, no address rewriting)
```

Modules: `home`, `blog`, `blog-article`, `contact`, `faq`, `about`, `storefront`.

## Languages

The address decides the language: `/about` is English, `/uk/about` is Ukrainian. The blog is English only. A language that is unknown is a 404, and so is a disabled one, except in a browser that previews it ([below](#the-preview-of-a-disabled-language)). The decisions behind this are in [ADR 0048](../../docs/adr/0048-marketing-locale-routing-and-chrome.md).

### In a client component

`useSite()` from `@app/lib/site` gives everything a component needs to know about the page it stands on. It works under both root layouts, in dialogs, in the 404 and in the error page, and throws outside them.

| Member                           | What it is                                                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locale`                         | The language of the page                                                                                                                                                      |
| `languages`                      | The enabled languages and the previewed one, in the coach's order; empty when the list cannot be read                                                                         |
| `chrome`                         | The words of `navigation`, `footer`, `leadForm` and `errors`. Each part has the `locale` it was served in and its `words`; each word is `{ text, locale }` and is never blank |
| `href(stored)`                   | An address in the page's language: `/storefront` becomes `/uk/storefront`. External addresses, hashes and blog paths stay as they are                                         |
| `langAttribute(own, enclosing?)` | The `lang` for an element whose text is in `own`, or `undefined` when none is needed. `enclosing` is the language of the element around it, the page's by default             |

```tsx
"use client";

import { Stack, Typography } from "@mui/material";

import { PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { SiteLink, SiteText, useSite } from "@app/lib/site";

export const ReadyNote = () => {
  const { chrome, langAttribute } = useSite();
  const { locale, words } = chrome.leadForm;

  return (
    <Stack lang={langAttribute(locale)}>
      <Typography>
        <SiteText word={words.successMessage} within={locale} />
      </Typography>

      <SiteLink href={PAGE_SLUG_PATH_MAP[PageSlug.STOREFRONT]}>
        <SiteText word={chrome.navigation.words.storefront} within={locale} />
      </SiteLink>
    </Stack>
  );
};
```

- The root of a part takes `lang` from `langAttribute`; a word inside it goes through `SiteText`, which marks the word when it is in another language than the part. A dialog is drawn outside the page's tree, so its root takes `lang` too.
- Every internal link goes through `SiteLink`, or through `href` for a component that takes an address (`<Button component={SiteLink} href={...}>`). Name a page with `PAGE_SLUG_PATH_MAP[PageSlug.FAQ]`, which is its English address; a link the coach stored is passed as it is. ESLint refuses `next/link`, `useRouter` and `redirect`, and an `href` written as a plain string, `href="/..."`. It does not see a template literal, a variable or a spread, so an address of that kind on a plain `Button` is checked in review.
- A section or a product of a page says its language itself: `data.servedLocales.<section>`, `product.servedLocale`. `sectionLang(servedLocale, locale)` turns the first into the section's `lang`.
- Format numbers and dates with `Intl` and `locale`.

### In a server component

`readSite(locale)` from `@app/lib/site/server` gives the same `locale`, `languages` and `chrome`, once per render. Pass `locale` down from the page definition; do not read it from the address.

### The preview of a disabled language

The coach presses "Preview" in the admin and gets a signed cookie for one language, for 8 hours. While the cookie is valid, that browser is served the language as if it were enabled, under a strip that says so and holds the exit. The decision is in [ADR 0049](../../docs/adr/0049-previewing-a-disabled-language.md). Two things have to respect it:

- **A new reader of CMS pages** takes its functions from `await readPagesApi(locale)` (`src/lib/site/server/pages-api.ts`), never from `cmsPagesPublicApi` or `cmsPagesPreviewApi` directly. The first would answer 404 in a preview; the second checks no cookie and would show the language to everybody. The list of languages is `languages` of `readSite(locale)`; `readLanguageCatalog()` is for the files of `src/lib/site/server/` only.
- **Anything new that is fixed to the top of the window** has to stand under the strip, or the strip covers it. `PreviewFrame` (`src/lib/components/layout/preview/index.tsx`) holds the rules, and they exist only during a preview. An element inside the page (the header, the skip link) gets `top: auto`, which puts a fixed box at its place in the flow, right under the strip. A portal (the menu's drawer, the dialogs) gets the measured height of the strip as its `top`.

### Add a word to the chrome

No English text is written in a component. A new word of an existing `site` section starts with its field in the schema, `packages/contracts/src/entities/cms/pages/pages.schema.ts`. From there on `pnpm check-types` names every other place until it is done:

1. its English in `SECTION_DEFAULTS` (`section-defaults.ts`) and its kind in `SECTION_FIELD_KINDS` (`section-field-kinds.ts`), both beside the schema;
2. one line in the section's resolver in `src/lib/site/site-chrome.ts`;
3. its editor row in `apps/admin/src/modules/pages/config/site-section-fields.ts`;
4. the samples of the tests: `src/test/site.fixtures.ts`, in both languages, and `packages/api-server/src/endpoints/cms/pages/__fixtures__/section-data.ts`;
5. its Ukrainian in `packages/api-server/scripts/site-chrome-seed-words.ts`, as long as the seed script exists.

Then the tests ask: those that compare a whole section list its words, here `src/lib/site/site-chrome.test.ts` (for the footer) and, for the seed, `packages/api-server/scripts/__fixtures__/site-chrome-seed-strings.ts` and `site-chrome-seed*.test.ts`.

The seed is a script for one run. Once it has run on production, delete `packages/api-server/scripts/site-chrome-seed*`, its two files in `scripts/__fixtures__/` and [its runbook](../../docs/runbooks/site-chrome-seed.md); step 5 goes with it.

Rows already stored do not have the word: the site shows the default, and the coach sees a blank field, until someone fills it.

A word that belongs to a page section and may be blank there has its English in `LISTING_FALLBACKS`, `src/lib/site/listing-copy.ts`.

### Add a section to the chrome

A new section of `site` needs, in `packages/contracts/src/entities/cms/pages/`:

1. its key in `PAGE_SECTIONS_MAP.site` (`pages.constants.ts`) and its schema in `pages.schema.ts`;
2. in `pages-api.schema.ts`: its entry in `SECTION_SCHEMAS`, its `variantOf` and `adminVariantOf` lines, and its field in `getSitePageResponseSchema`; its entry under `site` in `served-locales.schema.ts`;
3. its English in `SECTION_DEFAULTS` and its kinds in `SECTION_FIELD_KINDS`.

And outside the contracts:

4. `getSitePage` in `packages/api-server/src/endpoints/cms/pages/public.ts`, and the sample in `__fixtures__/section-data.ts` beside it;
5. in `apps/admin/src/modules/pages/config/`: its fields in `site-section-fields.ts`, its form in `section-forms.tsx` and its name in `section-labels.ts`;
6. here: its part in `SiteChrome` and its resolver in `src/lib/site/site-chrome.ts`, and both samples in `src/test/site.fixtures.ts`.

The compiler does not ask for two of these: the field in the response with its served language (step 2), and the part in `SiteChrome` (step 6). Without them the coach can write the section and the site never shows it. The tests that count or list the sections of `site` ask for the new one in the contracts, in the server and in the admin. The admin creates the rows, with the English defaults, when somebody next opens the site page there.

### Add a page

For a page whose slug, sections and response the CMS contracts already have:

1. `src/lib/api/endpoints/pages.ts`: the request, with `locale`;
2. `src/modules/<page>/`: the content component, and `page.ts` with `defineSitePage({ slug, read, Content })`. The title and description come from the `seo` section of `slug`, not from `read`;
3. `src/app/(en)/(pages)/<page>/page.tsx` with `englishRoute`, and `src/app/[locale]/(site)/(pages)/<page>/page.tsx` with `localizedRoute`; copy the pair of `about`. A route file holds no text, no markup and no reading;
4. `src/lib/config/navigation.ts`: `TRANSLATED_PAGES`, so that the language switch stays on the page, and `MENU_PAGES` if it belongs in the menu;
5. `src/app/sitemap.ts`.

A page without a file under `[locale]` is a 404 in every other language. If links must lead to its English address, as they do to the blog, teach that to `src/lib/site/localized-href.ts`.

`defineSitePage` is for a page that is a CMS slug: its address, its metadata and its `seo` section all come from the slug. A page behind a personal link is not one. It needs a route file of its own, and the language switch does not know its address: it leads to the home page, and the visitor loses the link.

### Add a form

The contact form and the lead form are built from the same pieces. A third public form takes them too:

- **The fields:** `FormTextField` from `@app/lib/components/ui`, with the limit of the contract. It goes through `limitedField` (`@app/lib/forms`), which cuts a pasted text at the limit and never in the middle of an emoji. Call `limitedField` yourself only for a field that is not a `FormTextField`.
- **The failure and the button:** `FormError` and `FormSubmitButton`. A screen reader announces the first; the second holds while the form is not valid or its request is on the way.
- **The request:** a hook of its own over `useSubmission` (`src/lib/hooks/use-submission.ts`), as `useSubmitLead` is. It sends one request per press, also when the second press comes before the button is drawn disabled.
- **The check:** `zodResolver(schema, undefined, { raw: true })`. The contract's schemas clean the text, and without `raw` the browser would send the cleaned one: cleaning can make a text longer (`…` becomes three dots), and the server would then refuse a text that stood within the limit on the screen. With `raw` the server alone cleans. So in the contract a field that must hold something is checked after the cleaning, as `contact` is: `.transform(…).pipe(z.string().trim().min(1, …))`.

## Conventions

- Animations use `framer-motion` — only this app pulls it in.
- Page bodies are read over the HTTP loopback, once per render, through the page's definition. The chrome and the list of languages are read in-process by `readSite`, and the title and description of a page by `readPageSeo`, apart from its body: Next prefetches the head of every visible link, so a request made in `generateMetadata` is made once per link on the screen.
- Marketing reads from the CMS context only — it does not import LMS or coaching contracts. See [`docs/BOUNDED-CONTEXTS.md`](../../docs/BOUNDED-CONTEXTS.md) for context boundaries.
- Public surface — no NextAuth instance lives here. Any state-changing endpoint (contact form) MUST be rate-limited via the Upstash helper from `@repo/api-routes`.
- Billing flow is currently stubbed (the storefront can browse but cannot charge). Real payment integration lives behind a separate ADR/feature, not yet shipped.

## Related ADRs

- [ADR 0010 — BFF via HTTP loopback for RSC](../../docs/adr/0010-bff-via-http-loopback-for-rsc.md)
- [ADR 0017 — Anemic domain model acceptable pre-product](../../docs/adr/0017-anemic-domain-model-acceptable-pre-product.md)
- [ADR 0045 — Localization is CMS data](../../docs/adr/0045-cms-managed-localization.md)
- [ADR 0046 — Chrome, page SEO and the offer are CMS sections](../../docs/adr/0046-chrome-and-seo-as-cms-sections.md)
- [ADR 0048 — Route trees, in-process chrome and the language mark](../../docs/adr/0048-marketing-locale-routing-and-chrome.md)
- [ADR 0049 — Looking at a language before it is public](../../docs/adr/0049-previewing-a-disabled-language.md)
- [ADR 0020 — API design decisions](../../docs/adr/0020-api-design-decisions.md) (pagination, error shape)

See the root [README](../../README.md) for the full architecture overview.
