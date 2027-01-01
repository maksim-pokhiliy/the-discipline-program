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

Optional: `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (rate limiting on contact forms), Sentry tokens, `SKIP_ENV_VALIDATION=1` (CI/build bypass).

## Layout

```
src/
  app/
    (en)/                 English, at the unprefixed addresses: root layout, 404, error page
      (pages)/            home, storefront, about, contact, faq, blog, blog/[slug]
    [locale]/             Every other enabled language, under /{code}: root layout, 404, error page
      (site)/layout.tsx   The guard: 404 unless the segment is an enabled language
      (site)/(pages)/     home, storefront, about, contact, faq
      (site)/[...rest]/   404 for an address no page owns
    api/                  Route handlers (CMS read endpoints, contact and lead intake, revalidation)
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

The address decides the language: `/about` is English, `/uk/about` is Ukrainian. The blog is English only. A language that is disabled or unknown is a 404. The decisions behind this are in [ADR 0048](../../docs/adr/0048-marketing-locale-routing-and-chrome.md).

### In a client component

`useSite()` from `@app/lib/site` gives everything a component needs to know about the page it stands on. It works under both root layouts, in dialogs, in the 404 and in the error page, and throws outside them.

| Member                           | What it is                                                                                                                                                                    |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `locale`                         | The language of the page                                                                                                                                                      |
| `languages`                      | The enabled languages, in the coach's order; empty when the list cannot be read                                                                                               |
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
- Every internal link goes through `SiteLink`, or through `href` for a component that takes an address (`<Button component={SiteLink} href={...}>`). Name a page with `PAGE_SLUG_PATH_MAP[PageSlug.FAQ]`, which is its English address; a link the coach stored is passed as it is. ESLint refuses `next/link`, `useRouter`, `redirect` and any literal `href="/..."`, but it cannot see a variable given to a plain `Button`.
- A section or a product of a page says its language itself: `data.servedLocales.<section>`, `product.servedLocale`. `sectionLang(servedLocale, locale)` turns the first into the section's `lang`.
- Format numbers and dates with `Intl` and `locale`.

### In a server component

`readSite(locale)` from `@app/lib/site/server` gives the same `locale`, `languages` and `chrome`, once per render. Pass `locale` down from the page definition; do not read it from the address.

### Add a word to the chrome

No English text is written in a component. A new word of an existing `site` section needs:

1. the field in its schema, `packages/contracts/src/entities/cms/pages/pages.schema.ts`;
2. its English in `SECTION_DEFAULTS` (`section-defaults.ts`) and its kind in `SECTION_FIELD_KINDS` (`section-field-kinds.ts`), both beside the schema;
3. one line in the section's resolver in `src/lib/site/site-chrome.ts`;
4. its editor row in `apps/admin/src/modules/pages/config/site-section-fields.ts`.

Each of these is a type error until it is done. Rows already stored do not have the word: the site shows the default, and the coach sees a blank field, until someone fills it.

A word that belongs to a page section and may be blank there has its English in `LISTING_FALLBACKS`, `src/lib/site/listing-copy.ts`.

### Add a page

For a page whose slug, sections and response the CMS contracts already have:

1. `src/lib/api/endpoints/pages.ts`: the request, with `locale`;
2. `src/modules/<page>/`: the content component, and `page.ts` with `defineSitePage({ slug, read, Content })`;
3. `src/app/(en)/(pages)/<page>/page.tsx` with `englishRoute`, and `src/app/[locale]/(site)/(pages)/<page>/page.tsx` with `localizedRoute`; copy the pair of `about`. A route file holds no text, no markup and no reading;
4. `src/lib/config/navigation.ts`: `TRANSLATED_PAGES`, so that the language switch stays on the page, and `MENU_PAGES` if it belongs in the menu;
5. `src/app/sitemap.ts`.

A page without a file under `[locale]` is a 404 in every other language. If links must lead to its English address, as they do to the blog, teach that to `src/lib/site/localized-href.ts`.

## Conventions

- Animations use `framer-motion` — only this app pulls it in.
- Page bodies are read over the HTTP loopback, once per render, through the page's definition. The chrome and the list of languages are read in-process by `readSite`.
- Marketing reads from the CMS context only — it does not import LMS or coaching contracts. See [`docs/BOUNDED-CONTEXTS.md`](../../docs/BOUNDED-CONTEXTS.md) for context boundaries.
- Public surface — no NextAuth instance lives here. Any state-changing endpoint (contact form) MUST be rate-limited via the Upstash helper from `@repo/api-routes`.
- Billing flow is currently stubbed (the storefront can browse but cannot charge). Real payment integration lives behind a separate ADR/feature, not yet shipped.

## Related ADRs

- [ADR 0010 — BFF via HTTP loopback for RSC](../../docs/adr/0010-bff-via-http-loopback-for-rsc.md)
- [ADR 0017 — Anemic domain model acceptable pre-product](../../docs/adr/0017-anemic-domain-model-acceptable-pre-product.md)
- [ADR 0045 — Localization is CMS data](../../docs/adr/0045-cms-managed-localization.md)
- [ADR 0046 — Chrome, page SEO and the offer are CMS sections](../../docs/adr/0046-chrome-and-seo-as-cms-sections.md)
- [ADR 0048 — Route trees, in-process chrome and the language mark](../../docs/adr/0048-marketing-locale-routing-and-chrome.md)
- [ADR 0020 — API design decisions](../../docs/adr/0020-api-design-decisions.md) (pagination, error shape)

See the root [README](../../README.md) for the full architecture overview.
