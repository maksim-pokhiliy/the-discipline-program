# 0049. Looking at a language before it is public: a signed pass, and readers of its own

- **Status:** Accepted (with known gaps — see Consequences)
- **Date:** 2027-01-02
- **Deciders:** Owner (storefront-billing D-21) and planner (rulings on the preview of a language)
- **Tags:** `marketing`, `admin`, `localization`, `security`, `nextjs`

## Context

[ADR-0045](0045-cms-managed-localization.md) makes a language a row of the CMS catalog that starts disabled, and the site answers 404 for a disabled one. So the coach could write a whole translation in the admin and see it on the site only by making it public first. What is missing is a look at the real site in that language, with its menu, its dialogs and its English gaps, while everybody else still gets the 404.

The forces:

- The admin and the site are two deployments on two hosts. The coach is signed in on the admin only; the site has no sign-in and keeps no session.
- The two apps share the database and one optional variable, `REVALIDATE_SECRET`, which the admin sends when it tells the site that a page has changed.
- Whether an address exists is decided per request, above `loading.tsx` ([ADR-0048](0048-marketing-locale-routing-and-chrome.md)). The body of a page is read over the HTTP loopback ([ADR-0010](0010-bff-via-http-loopback-for-rsc.md)) and the chrome in-process, so two kinds of readers must agree on what is previewed.
- A visitor's pages must not change, nor cost one more query.

## Decision

1. **The way from the admin to the site is a ticket, the stay on the site is a pass.** "Preview" on the Languages page opens `GET /api/admin/locales/[code]/preview` in a new tab. It checks that an admin is signed in and that the language exists and is off, and leads to `/api/preview?proof=<ticket>` on the site. The site checks the ticket, sets the pass as the cookie `tdp-preview` and leads to the home page of that language. The ticket works for 60 seconds because it stands in an address; the pass works for 8 hours and stands in a cookie that is `HttpOnly`, `SameSite=Lax`, bound to the host, and `Secure` on https. "Exit preview" posts to `/api/preview/exit`, which deletes the cookie.
2. **Both are signed values, `{value}.{expires}.{mac}`.** The value is the code of one language. `signValue` and `readSignedValue` in `@repo/api-routes` derive a key from `REVALIDATE_SECRET` for each purpose (HKDF-SHA256) and sign with HMAC-SHA256. A ticket is no pass, a pass is no ticket, and neither is the secret. Nothing is stored. Without the variable there is no preview, so the variable is the switch and there is no feature flag.
3. **A disabled language has readers of its own.** `createPagesApi` in `packages/api-server/src/endpoints/cms/pages/public.ts` builds two objects of the same type that differ only in which language they admit. `cmsPagesPublicApi` admits an enabled one. `cmsPagesPreviewApi` admits any that exists, so a language that is switched on while it is previewed stays served. The public readers have no argument that could make them serve a disabled language.
4. **One door leads to the preview readers.** `cmsPagesPreviewApi` checks no proof. It may be called only after a valid pass for the same language was read, and in the site only `readPagesApi(locale)` in `apps/marketing/src/lib/site/server/pages-api.ts` does that. The in-process reads and the public page route both go through it. The loopback carries the browser's cookie, so the body of a page follows the same pass as its chrome. A new reader goes through `readPagesApi` too.
5. **The list of languages comes from `cmsLocalePreviewApi.getCatalog(code)`.** It answers the enabled languages and, beside them, the one named if it is disabled. The guard, the language switch and the admin's route read it. A pass opens one language: every other disabled one stays a 404.
6. **A previewed page says so, and a visitor's page has no trace of it.** While the language is disabled and a pass is there, `SiteShell` puts `PreviewFrame` around the page: a strip that names the language and holds the exit. Without a preview the frame is not rendered. The strip has no words in the CMS: it speaks to the coach, in English.

## Consequences

- **Positive:** the coach sees the site itself, not a copy of it, and can walk through it. An address copied from a log or a history opens nothing after a minute. What the public readers serve did not change, and neither did the number of queries behind a visitor's page.
- **Negative:** a ticket can be used more than once within its minute, and whoever holds it or the pass can read that one unfinished translation. A pass cannot be taken back one at a time: a new secret ends every preview. The pass lives in one browser, so the coach presses "Preview" again in another. One browser previews one language at a time: the preview of a second language ends that of the first, whose open tabs answer 404 at the next step. The secret has to be random, because a proof lets its holder test guesses without asking the server. The site answers every dead link with one sentence and does not say whether the minute is over or the secrets differ; its log says whether it has a secret at all. `global-error.tsx` has no strip.
- **Neutral:** `REVALIDATE_SECRET` now does two things, and both projects need the same value (`docs/DEPLOY.md`, "The secret of the admin and the site"). It travels as a bearer token and never in an address. `proof=` is masked in the addresses Sentry gets, as `secret=` is. Anything fixed to the top of the site's window has to stand under the strip; the rules are in the site's README. The public page route, `/api/public/pages/[pageSlug]`, answers the same address differently with a pass and without one, so no shared cache may stand in front of it unless it leaves previewed answers out.

## Alternatives considered

- **Next's `draftMode`.** It is made for previews. Rejected: it is one value for the whole build, without a language and without an end, so a proof of our own would still stand beside it. Its cookie is `SameSite=None` outside development, which an embed on any site can set. There is no prerendered page here for it to bypass.
- **A row in the database per preview.** It could be used once and be revoked. Rejected: a migration and a read per request, to protect a read-only look at a text that is about to be public.
- **One signed value for the address and the cookie.** One purpose less. Rejected: an address copied from a log would work as a cookie for hours, or the preview would last a minute.
- **An argument on every public reader, or a parameter of the loopback.** No second object. Rejected: every caller could then ask for a disabled language, and a parameter anybody can send needs the proof in it again.
- **`AsyncLocalStorage`.** The readers would learn of the preview by themselves. Rejected: it is invisible in the signatures, and a render and a route handler would each have to open it.
- **`noindex` on a previewed page.** Rejected: a crawler has no pass and gets the 404, `/api/` is closed in `robots.txt`, and the preview would differ from the page that will be public.

## References

- [ADR-0045](0045-cms-managed-localization.md), [ADR-0046](0046-chrome-and-seo-as-cms-sections.md), [ADR-0048](0048-marketing-locale-routing-and-chrome.md), [ADR-0010](0010-bff-via-http-loopback-for-rsc.md).
- [`docs/DEPLOY.md`](../DEPLOY.md) — the variable, the order of setting it, and how to check it.
- [`apps/marketing/README.md`](../../apps/marketing/README.md) — what a new reader or a new fixed element has to do.
- `packages/api-routes/src/{signed-value,bearer-secret,page-load}.ts`; `packages/contracts/src/entities/cms/locale/locale-preview.ts`; `packages/api-server/src/endpoints/cms/{locale,pages}/public.ts`; `apps/admin/src/app/api/admin/locales/[code]/preview/route.ts`; `apps/marketing/src/app/api/preview/`, `apps/marketing/src/lib/site/server/`, `apps/marketing/src/lib/components/layout/preview/`.
