# 0047. The letters and the pages without a sign-in take their words from a set per language in code

- **Status:** Accepted
- **Date:** 2026-12-31
- **Deciders:** Owner (storefront-billing D-33, point 7) and planner (step 2.1b rulings)
- **Tags:** `localization`, `platform`, `email`, `iam`, `billing`

## Context

The marketing site sells in several languages, and its words belong to the coach: they are CMS content ([ADR-0045](0045-cms-managed-localization.md)). Since step 2.1a a stranger buys there without an account. What he meets next is the platform's: the letter about his payment with a link to set a password, the page behind that link, the sign-in, the page of a forgotten password. All of that was English, for a buyer who may have read, chosen and paid in Ukrainian.

The owner decided (D-33) that the letters follow the language of the purchase, that these pages are Ukrainian by default, and that the platform gets a base for languages without a CMS. He added that it goes the way of the site later, with the set of languages and the words of each in the admin, so the base must let both move there.

[ADR-0021](0021-architectural-risks-six-month-horizon.md), item 4, named this risk in April: no infrastructure for a second language, English strings in shared packages, and as the trigger the first user who does not read English. It proposed a message catalog before the launch and `next-intl` or a similar library after it.

The constraints:

- The letters are rendered in `@repo/email` for `api-server`, the pages by a Next.js application. There is no runtime that both share.
- A letter that failed is sent again under the same key at Resend, which refuses the same key with another body. So a repeat must not change its language or its title. The letter of a first payment can still change its text: it reads its link and its access when it leaves.
- The pages without a sign-in are the way to the money already paid. They must not depend on one more query.
- English must stay what it is: the head coach, the admin and every present athlete read it.

This decision covers the letters to a person and the platform's four routes without a sign-in: `/login`, `/forgot-password`, `/invite/[token]` and `/reset-password/[token]`. It leaves alone the cabinet of the athlete and of the coach, the error and not-found pages, the lead letter to the head coach, the admin, the iOS app and what Monobank shows. Those stay English.

## Decision

1. **Words are data in code, a set per language.** A text is a plain string with named places in braces (`"Welcome, {name}"`). A text that depends on a number is one string per category of `Intl.PluralRules`. A set holds no function, no markup and no half of a sentence, so its shape is what a row of a database could hold.
2. **One helper, two stores.** `packages/shared/src/helpers/words.ts` has the types and `fillWords` and `fillCounted`. The letters keep their sets in `packages/email/src/words/`, the pages theirs in `apps/platform/src/lib/words/`. Neither imports the other. Each has one registry, `sets.ts`, and every list, condition and fallback is derived from its keys.
3. **English is the measure.** Every other set is typed as `WordsLike` of the English one: a missing key or a missing place does not compile. What types cannot see, a place that only the other language has and a missing plural form, tests check over every set of the registry.
4. **A page learns its language on the server**, in this order: `lang` in the address, the cookie `tdp-lang`, Ukrainian. The proxy alone writes the cookie, for a year, when a page is loaded with a `lang` that has words, and it carries that `lang` along when it turns a visitor away to the sign-in. Every page offers the other languages as plain links. A client component gets the words it shows as props and imports types only, so no set reaches a JavaScript file of the browser.
5. **The root layout stays one, static and English.** The frame of these pages carries `lang` around all of its content and sets it on `<html>` while it is shown.
6. **A letter has the language of the account, `User.locale`.** The one writer is the first record of a payment for a purchase from the site. Null reads as English, and so does a language without words here. A billing letter fixes its language and the title of the product in its own row (`BillingEmail.locale`) in the moment it is owed. Every link of a letter names its language, English included, because a page that is told nothing is Ukrainian.

**To add a language:** write one set in each store and one line in each `sets.ts`. Nothing else changes: the switch, the address, the cookie, the proxy and the letters read the registry. The two registries may differ. A language that the site sells in and the letters do not have gets English letters.

**To move the words to the admin:** a reader with a cache takes the place of `sets.ts`, and the compiler's check becomes a check at saving, for the same places and all plural forms. The keys, the callers and the helper stay.

**What this answers of ADR-0021, item 4.** The trigger has fired, and the catalog exists for the letters and the pages above. A library is not taken, for the reasons below. The labels in the contracts, the toasts of the hooks and the cabinet are not extracted: they have no reader of another language yet.

## Consequences

- **Positive:** a buyer goes from the site through the payment, the letter and the password in one language. A forgotten translation stops the build and not a buyer. The pages and the letters ask no query for a word, and the package gains no dependency from outside the repository.
- **Negative:** a change of a word is a release, and the coach cannot make it. A word that both the letters and the pages need stands in two stores. `/login` and `/forgot-password` are rendered per request instead of being static. The raw HTML of a Ukrainian page says `<html lang="en">` around a frame in Ukrainian until the page is hydrated. A signed-in athlete still meets an English cabinet after a Ukrainian sign-in.
- **Neutral:** the site's `en` and `uk` and the platform's are separate lists: enabling a language in the CMS adds no words here. A link sent before this step has no `lang` and opens in the remembered language or in Ukrainian. `@repo/email` has its first workspace dependency at run time, `@repo/shared`. Types from a set are taken with `import type`: under `verbatimModuleSyntax` an inline `type` leaves an import that would bring the whole set along.

## Alternatives considered

- **A library (`next-intl`, `i18next`, `react-intl`).** Plural forms, formats and an integration with the router that somebody else maintains, and familiar to a newcomer. Rejected: the letters are not a Next.js application and would need a second setup; `next-intl` wants a provider with the messages on the client or a segment `[lang]`; the syntax of ICU messages puts the logic of plurals into a string that a coach is to edit one day. What is needed of it is the replacement of a name in braces and one call of `Intl.PluralRules`, and the check of keys and places would have to be built on top anyway.
- **The words in the database from the start**, as the content of the site (ADR-0045). It is where the owner wants to arrive. Rejected for now: every sign-in and every letter would hang on a query or on a cache with an age of its own, a letter repeated word for word would need words with versions, a missing key would be found in production instead of by the compiler, and the screen in the admin is a step of its own. The shape of a set keeps the way open.
- **Two root layouts, or addresses such as `/uk/login`.** `<html lang>` would be right in the raw HTML, and with a segment `/login` could stay static. Rejected: measured on Next 16, both end the sign-in with a full load, which loses the toasts and the cache of queries, and the error pages lose their common root.
- **The language chosen in the browser**, from `navigator.language` or the local storage. The pages would stay static. Rejected: the other language flashes, nothing works without scripts, and the language of a browser is not the one a person bought in.
- **The language of a letter read when it is sent.** It would save the column on the letters. Rejected: a repeat could differ from the first try, which Resend refuses, and the buyer could get one letter in two languages.

## References

- [ADR-0045: CMS-managed localization](0045-cms-managed-localization.md) and [ADR-0046](0046-chrome-and-seo-as-cms-sections.md): the languages and the words of the site.
- [ADR-0021: Architectural risks](0021-architectural-risks-six-month-horizon.md), item 4: the risk answered here in part.
- [ADR-0044](0044-monobank-provider-and-subscription-per-product.md): the billing model behind the letters.
- [Bounded Contexts](../BOUNDED-CONTEXTS.md), sections 1 and 5: `User.locale` and who writes it, and what Billing reads of a product's translation.
- `packages/email/README.md`, "Languages"; `packages/api-server/src/endpoints/billing/README.md`, "The language of the buyer" and "The emails".
- `initiatives/storefront-billing/decisions.md`: D-21 (the site's words belong to the coach), D-33 (the site sells; the language of the letters and of the pages).
