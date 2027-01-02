# Bounded Contexts

- **Status:** Draft — first cut of the context map for the repo. Living document.
- **Date:** 2026-04-10
- **Audience:** Anyone touching `packages/contracts`, `packages/api-server`, or the route handlers in the three apps.
- **Scope:** The five bounded contexts that exist in the codebase today (CMS, LMS, Coaching, IAM, Billing), plus the Storage supporting context.

## Why this document exists

The project already has a de-facto domain boundary — `schema.prisma` groups models by concept, `packages/contracts/src/entities/` contains entity folders, and the code routinely talks about "admin CMS", "the platform", "coach dashboard". This file is the canonical record of the context-first organization that landed across `packages/contracts/src/entities/` and `packages/api-server/src/endpoints/`. The intended reader uses this document to decide, for any new feature or refactor, which context a piece of code belongs to and which other contexts it is allowed to depend on.

## The five contexts at a glance

```
                ┌──────────────┐
                │     IAM      │  ← User, AthleteProfile, CoachProfile
                └──────┬───────┘
                       │ everyone has a User
            ┌──────────┼──────────┬──────────┐
            ▼          ▼          ▼          ▼
      ┌─────────┐  ┌────────┐  ┌────────┐  ┌─────────┐
      │   CMS   │  │  LMS   │  │ Coach. │  │ Billing │
      │ (mktg   │  │ (plan  │  │(profile│  │(products│
      │ content │  │ list + │  │ notes, │  │,prices, │
      │ + forms)│  │ enroll-│  │action  │  │subscrip.│
      │         │  │ ments) │  │items,  │  │,trans.) │
      │         │  │        │  │dashb.) │  │         │
      └────┬────┘  └───┬────┘  └───┬────┘  └────┬────┘
           │           ▲           │            │
           │           ├───────────┘            │
           │           │ Coaching reads LMS     │
           │           │ state                  │
           │           │                        │
           │           └────────────────────────┤
           │      Billing binds products to     │
           │      plans and links enrollments   │
           │                                    │
           └────────► Product is a shared  ◄────┘
                       entity with two
                       facets: CMS view
                       and Billing view
```

- **IAM** sits under everything. Every other context assumes a `User` exists and has a stable ID.
- **CMS** is the marketing surface — landing page content, blog posts, reviews, contact-form inbox. Mostly read on `apps/marketing`, mostly written on `apps/admin`.
- **LMS** is the training surface — training plan metadata and athlete enrollments. Owned by `apps/platform`.
- **Coaching** sits on top of LMS and IAM. Coaching owns coach-athlete relationships, notes, action items, and the coach dashboard read model.
- **Billing** sells products and decides what a payment opens (ADR-0044). On `apps/platform` an athlete can start a purchase, read his subscriptions, cancel one and try his stored card again after a decline, through API routes that no screen calls yet. A buyer on the marketing site needs no account: he starts an order, and the confirmed money turns it into a purchase and, when the address has none, an account without a password. Monobank's webhook applies a payment or a refund: the subscription, the program and the coach. An hourly run charges the stored card when a period ends, ends what is not paid and finds the payments and refunds that no message told of. The athlete gets an email about a payment, a failed charge, a cancel and the end of his access, in the language he bought in; a refund brings none of its own. The product price is edited by the admin and rendered by the storefront through CMS (§7).
- **Mobile-compat** (supporting, added 2026-08-07 by apex-sunset P1.1) serves the legacy Spring wire contract under `/api/v1/*` — and since the 2026-09-17 apex cutover the unmodified App-Store iOS app IS served by it at `thedisciplineprogram.com/api/v1/*`. It owns `MobileLegacyIdentity` (the legacy integer id ↔ `User` map) and the legacy catalogs as code constants. It reads IAM for credentials, Coaching for the publish snapshot and LMS for the athlete's enrollments on the published plans, which it hands to the access gate in `authz/` (§8); `.dependency-cruiser.cjs` denies it CMS and Billing. Deliberately disposable — it is deleted wholesale when the app is redesigned, so nothing else should grow to depend on it.

The rest of this document describes each context in detail: what it owns, which invariants protect it, which other contexts it depends on, and where it lives.

---

## 1. IAM — Identity and Access

**Responsibility:** Who the user is, how they prove it, and what they are allowed to do. IAM is the authentication + authorization boundary. Every other context takes `userId: string` as a given and trusts that IAM already validated it.

### Aggregates and entities

| Aggregate / entity | Prisma model | Role                                                                       |
| ------------------ | ------------ | -------------------------------------------------------------------------- |
| `User` (root)      | `User`       | Identity, role, timezone, language, soft-delete. Email is the natural key. |

### Value objects

- `Role` (`ATHLETE | COACH | HEAD_COACH | ADMIN`) — authorization primitive.
- `timezone: string` — stored as IANA string.
- `email: string` — stored in lower case. `emailAddressSchema` trims and lowers what an admin types, when he creates a user and when he changes an address. An admin can change it, and so can the buyer whose order opened the account (§5), as long as it has no password.
- `locale: string | null` — the language that the letters to this account are written in. Null means that nobody chose one, and the letters are English. It is written in one place, by Billing, when a payment of a purchase from the site is recorded (§5); nobody edits it, and no contract shows it. A letter asked for on the page of a forgotten password takes the language of that page while the account has none.
- `isNameFromPurchase: boolean` — the name was typed by a buyer on the site, and anybody can type any name for any address. `createPendingAthleteInTx` writes `true` for the account that a paid order opens; nothing else writes the column, not a password that is set, a corrected name or a moved address. No contract shows it.

### Invariants

- **Email is unique.** `User.email @unique`.
- **One user may have at most one `AthleteProfile` and at most one `CoachProfile`.** Enforced by `@unique` on `userId` in both profile tables.
- **Soft-deleted users should not authenticate.** Enforced by the soft-delete extension in `packages/api-server/src/db/client.ts` on every read path.
- **A name that a buyer typed is printed only after a password was set.** Until then `recipientNameOf` (`endpoints/iam/recipient-name.ts`) answers null, so the letters of IAM and the page of an invitation greet without a name. The holder of the mailbox is known only once he set a password.
- **Cannot remove the last admin.** Application-level check in `iamUserAdminApi.updateRole`.
- **An address that an admin changes takes nothing of the old one along.** `changeAddressInTx` (`endpoints/iam/address-change.ts`) runs in the transaction of the admin's save. It clears `emailVerified`, raises `tokenVersion`, which ends every session of the account, and ends the open password resets and all invitations sent before. An account without a password gets a new invitation; a password that is set stays. The address of a deleted account is free, because the deletion renames it. An address that another account holds is refused with a `ConflictError` that names the field `email`, and nothing of the save is written.
- **The locks of that change have one order and one budget.** The lock of the admins, only when the save takes the role from an admin; then the advisory lock of the account's links (`resend:<userId>`), its live invitations and its live resets, and after them the account's own row. Billing takes its part in the same order (§5). The waits for a lock in that save share a budget of 700 ms (`endpoints/iam/lock-budget.ts`): each statement that may wait gets its share of what is left as `lock_timeout`, and as `statement_timeout` that share and an allowance for its own work, 100 ms for the statements of one group together. The second limit is there because Postgres begins `lock_timeout` anew for every holder of a row. So all the waits together stay below the second after which Postgres looks for a deadlock, and a payment that waits behind the change is not the one that is ended. A statement that is cut answers 503 and leaves nothing of the save.
- **A link that a change of the address ended is unknown from then on.** Its row stays, with a mark in place of the hash. `withdrawn:` is the mark of the buyer's repair, and such a row still counts in the limit of invitations in 24 hours. `moved:` is the mark of an admin's change, and such a row does not count, so the letters to a wrong address take nothing from the right one. That change marks every invitation of the account anew, those of an earlier repair too, and they leave the limit with the others.
- **The letter to a changed address is sent after the commit and never undoes it.** The save waits up to 3 seconds for the mail service and answers with `letter`: `SENT`, `NOT_CONFIRMED`, or `NOT_DUE` when the address stayed. `NOT_CONFIRMED` does not say that the letter was lost. The same two outcomes answer an invitation that an admin sends again.

### Where it lives today

- **DB:** `User` and the `Role` enum in `schema.prisma`.
- **Contracts:** `packages/contracts/src/entities/iam/auth/`, `iam/user/` (subpath exports `@repo/contracts/iam/*`).
- **API — `api-server`:** `endpoints/iam/users-admin.ts`, `endpoints/iam/users-search.ts`, `endpoints/iam/auth-service.ts`. The save of an admin is `endpoints/iam/users-admin-update.ts`, its letter `endpoints/iam/send-changed-address-email.ts`.
- **Consumer apps:** all three. Each app has its own NextAuth route handler that proxies into `iamAuthService`.

### Dependencies

**None.** IAM does not import anything from the other four contexts. Every other context depends on `userId: string` coming from IAM, but IAM itself is self-contained.

---

## 2. CMS — Marketing Content and Inbound

**Responsibility:** Everything the marketing site renders, plus the inbox for contact-form submissions. The admin app writes structured content, the marketing app reads it and turns it into pages.

### Aggregates and entities

| Aggregate / entity              | Prisma model                 | Role                                                                                                                                                                                                             |
| ------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MarketingPage` (root)          | `MarketingPage`              | A CMS page keyed by slug: home, storefront, about, blog, contact, faq, offer, or the site pseudo-page.                                                                                                           |
| `MarketingPageSection`          | `MarketingPageSection`       | Child entity of `MarketingPage`. A fixed list of section keys per page, one row per key and locale; `Json` payload.                                                                                              |
| `site` pseudo-page              | `MarketingPage`              | Shared chrome in navigation, footer, leadForm and errors sections. No public URL; readable through the pages API.                                                                                                |
| `offer` page                    | `MarketingPage`              | Public offer in hero, requisites, terms and seo sections. The coach supplies seller details and legal terms.                                                                                                     |
| `MarketingLocale` (root)        | `MarketingLocale`            | A language of the site, keyed by its code (`en`, `uk`): name, enabled flag, order. English is the default locale.                                                                                                |
| `MarketingBlogPost` (root)      | `MarketingBlogPost`          | One blog article. Has publish/feature flags, category, tags, precomputed read time.                                                                                                                              |
| `MarketingReview` (root)        | `MarketingReview`            | A customer review shown on the home page and storefront.                                                                                                                                                         |
| `MarketingContactSubmission`    | `MarketingContactSubmission` | An inbound contact form submission. Append-only from public POST, triaged from admin.                                                                                                                            |
| **`Product` (marketing facet)** | `Product`                    | **Shared with Billing.** The marketing facet uses slug, title, description, features (rows with a stable `id`), the photo (`imageUrl`), isFeatured, isActive, and a translation of its words per locale. See §7. |
| `ProductTranslation`            | `ProductTranslation`         | Child of `Product`: one row per product and locale with the product's words (title, description, the text of each feature by its `id`), live or a draft.                                                         |

### Value objects

- `PageSlug` (`home | storefront | about | blog | contact | faq | offer | site`).
- `PublicPageSlug` — every `PageSlug` except `site`; only these slugs have marketing paths. English is unprefixed, other locales use `/{code}`. The `offer` path is modeled here; its rendered route arrives in step 0.4g.
- `SectionKey` — string literal union per page, in `PAGE_SECTIONS_MAP`.
- `LocaleCode` — two or three lowercase ASCII letters (`en`, `uk`, `crh`), validated by `localeCodeSchema` of `@repo/contracts/common`, which `@repo/contracts/cms/locale` exports as well; `api` and `faq` are reserved by site paths and rejected. It is the primary key of `MarketingLocale`, the URL prefix of a non-default locale (`/uk/about`) and the `html lang` value at once; regional variants (`pt-BR`) are out of scope. The default is `DEFAULT_LOCALE_CODE = "en"`.
- `MarketingBlogCategory` — fitness, nutrition, mindset, training, recovery, uncategorized.
- `ContactSubmissionStatus` — inbox triage state (new, in-progress, replied, closed).

### Invariants

- **Unique slug per page.** `MarketingPage.slug @unique`, `MarketingBlogPost.slug @unique`, `Product.slug @unique`.
- **One section per page, kind and locale.** `@@unique([pageSlug, section, locale])`.
- **The default locale always exists and stays enabled; every other locale starts disabled (`isEnabled @default(false)`).** The migration `20261016120000_cms_locales` inserts `en`; `ensureDefaultLocale` re-creates it when it is missing in `getLocales` and `createLocale` and on the default-locale paths of `getPageBySlug`, `updateSection` and `updateLocale`, while the public page reads never need it; `cmsLocaleAdminApi` refuses to disable or delete it (`BadRequestError`).
- **A locale with content cannot be deleted.** `cmsLocaleAdminApi.deleteLocale` refuses with a `ConflictError` naming both counts while a section row with content (`data` other than the `{}` the scaffold writes) or a translation of a product that is not deleted carries the locale; otherwise the locale's empty scaffold rows and the translations of deleted products go with it in one transaction. `marketing_page_sections.locale` and `app_product_translations.locale` → `marketing_locales.code` are `ON DELETE RESTRICT`, the backstop.
- **The locale order is dense, with English first.** `sortOrder` over the catalog is exactly `0..n-1` and `en` holds `0`. Three writers keep it, each in one transaction that first takes the advisory lock `pg_advisory_xact_lock(hashtext('cms-locale-order'))`: `createLocale` appends at `n`, `reorderLocales` rewrites the non-default locales to `1..n-1` and refuses with a `ConflictError` a list that is not exactly the catalog's non-default codes, and `deleteLocale` moves every later locale up by one. `updateLocale` takes no order.
- **A non-default locale falls back to English section by section.** The public read takes a section from the locale's own row when that row is active, parses and is non-empty, otherwise from the English row under the same three conditions, otherwise `null`. An unknown or disabled locale is a 404 before any page query, except that a browser with a signed pass for a disabled locale is served it (ADR-0049); English is read without a catalog lookup (ADR-0045). The admin catalog read counts a locale's translated sections by the same rule through the same function, `parseServedSectionData`: an active row of its own page whose section is a key of `SECTION_SCHEMAS` and which parses and is non-empty. The Languages page reads that count against the key count of `SECTION_SCHEMAS`; beside it the list carries how many of the products the site shows (active, not deleted) the locale serves translated and how many the site shows, and the Languages page shows both. The delete guard above keeps its wider notion of content (any `data` other than `{}`, drafts included); because "Clear translation" and a save with no word written both store exactly `{}`, a locale's row is content exactly when it holds a word the coach wrote.
- **A non-default section row is live only when every word is written.** `SECTION_FIELD_KINDS` in `@repo/contracts/cms/pages` classifies every string field of every section schema, list rows included, as a word or as shared (links, image URLs, icon names, row ids), and a test keeps it exhaustive. A list's structure is English's: every list row carries an `id`, which `SECTION_FIELD_KINDS` names as the identity of every list and classifies as shared; rows are added, removed and moved in English only, the editor gives an added row its `id`, and the migration `20261116120000_cms_list_row_ids` gave one to every stored English row and, to a row of another language, the `id` of the English row at its position unless its list already held that `id`. `updateSection` writes a non-default row from the English row of its section in one transaction: the English shared values and list rows, the locale's written words matched by row `id` (a translation's words belong to a row's `id`, never to its position, and a row without an `id` takes none), exactly `{}` when no word is written, and `isActive = true` only when every word whose English counterpart is written is written too. Otherwise the row is a draft: shown and edited in the admin, never served (the site falls back to English for that section), never counted. English rows are written as sent, with a fresh `id` for every list row that has none, and always active; an empty English write and an English list with two rows sharing an `id` are refused with a `BadRequestError`. Any inactive non-default row that the reader would otherwise serve reads as a draft in the editor, including the rows the hide-first rollback note of ADR-0045 deactivates.
- **A product is served in a locale from its live translation, whole, or in English, whole.** A product's words are its title, its description and the text of each feature; its slug, price, visibility flags, photo and the features' ids and order are shared and written in English only. Every feature carries a stable `id`: the editor gives an added feature one, the English write mints a missing one and refuses two features sharing one (`BadRequestError`), and the migration `20261125120000_cms_product_translations` gave one to every stored feature. A translation is one row per product and locale, written by the server from the English product at the save: the English features' ids and order with the locale's words matched by feature `id` (never by position), live only when every word whose English is written is written (the title and the description always), a draft otherwise, and absent while no word is written ("Clear translation" removes it). The public product reads serve a live translation as stored, with the English price and photo, and any other product in English; `English newer` follows `Product.wordsUpdatedAt`, which moves only when an English word or the feature list changes.
- **A replaced or removed product photo is deleted after the save commits.** The product update deletes the previous file only after its transaction commits, through a delete composed in `apps/admin/src/lib/server/` (never in the CMS barrel the marketing app imports); a failed delete is reported as a warning and never fails the save.
- **Section payload must match its Zod schema as a partial document.** The section PATCH parses writes through the section's discriminated variant; the admin page read uses `.deepPartial().safeParse(...)` and marks a stored row that fails it (`hasUnreadableData`) instead of failing the page; the public page read uses `.deepPartial().safeParse(...)`, warns on a schema mismatch and tries the next locale; an empty parsed object also falls back. A valid partial nested item stays in its own section, with no field-by-field English merge.
- **Section defaults apply only when missing default-locale rows are scaffolded.** `SECTION_DEFAULTS` holds eleven English payloads: the `seo` section of every public page and the four `site` sections. `getPageBySlug` lazily inserts these defaults for English and `{}` for all other sections or locales; `skipDuplicates` preserves every existing row, including a cleared `{}` row. The offer's hero, requisites and terms have no defaults or placeholder legal text. Public reads create nothing and fall back per section through stored rows only; `apps/marketing` shows the same constant behind every chrome word and SEO field a stored row lacks (ADR-0046, ADR-0048). A non-default read or write of a page scaffolds that page's missing English rows in the same way, so every locale row has an English row beside it.
- **Every public CMS page has SEO; site chrome has no page URL.** `seo` is the last section in editor order and a required nullable response field. A `site` section write targets the root layout for revalidation; a public-page section write targets its concrete localized path without a type (ADR-0046).
- **At most one featured blog post / featured product at a time.** Enforced inside `$transaction` by create, update and the featured toggle.
- **The public product order is `createdAt`, then `id`.** The home page, the storefront and the contact form read products in that order; the admin list keeps its own (newest first).
- **Read-time is derived, not authoritative.** Computed from `content` word count during create/update.
- **A message from the contact form is stored first and told by a letter after.** `createSubmission` (`endpoints/cms/contact/inbound.ts`) writes the row and then sends one letter to the head coach, in English. The visitor's request waits for the letter up to 3 seconds and succeeds whatever becomes of it. Delivery is not guaranteed: nothing tries again, a failure is only a line in the log, and without a head coach no letter is sent. The inbox of the admin holds every message.

### Where it lives today

- **DB:** `MarketingPage`, `MarketingPageSection`, `MarketingLocale` (migration `20261016120000_cms_locales`), `MarketingBlogPost`, `MarketingReview`, `MarketingContactSubmission`, and the `Product` model (shared with Billing) with its `ProductTranslation` rows (migration `20261125120000_cms_product_translations`).
- **Contracts:** `packages/contracts/src/entities/cms/pages/` (`@repo/contracts/cms/pages`), `cms/locale/` (`@repo/contracts/cms/locale`), `cms/blog/`, `cms/review/`, `cms/contact/`, `cms/product/`, `cms/dashboard/`. In `cms/pages`, `marketingPagePath(slug, locale)` builds public-page paths; `marketingRevalidationTarget` distinguishes those paths from the site root layout. `section-defaults.ts` owns `SECTION_DEFAULTS`; `pages.constants.ts` and `pages-api.schema.ts` own the section order and schemas. `cms/product/` owns the public `productSchema` (features as text, `imageUrl`), the admin product with feature rows, its per-locale read and the translation write.
- **API — `api-server`:** all CMS lives under `endpoints/cms/`, with entity endpoints in subfolders. The locale catalog is `endpoints/cms/locale/` (`cmsLocaleAdminApi`, `cmsLocalePublicApi`, and `cmsLocalePreviewApi`, which adds one named disabled locale to the enabled ones; `locale-order-lock.ts` serializes the order writers and `translation-progress.ts` counts translated sections); in `endpoints/cms/pages/`, `admin.ts` owns the page list, lazy scaffold and section write, `page-sections.ts` selects scaffold payloads and owns `parseServedSectionData` and the page-membership lookup `isSectionOfPage`, `public.ts` owns the seven public-page readers, `getSitePage` and `getPageSeo` (the `seo` section of one page alone), all built twice by `createPagesApi`: `cmsPagesPublicApi` admits enabled locales, `cmsPagesPreviewApi` any that exists and is called only after a pass was checked (ADR-0049), `served-sections.ts` reads the live rows for them and picks each section's language, `list-row-identity.ts` gives the rows of a list the stable ids a translation is matched by, and `image-cleanup.ts` deletes a replaced image that no stored section names any more. The admin page read (`getPageBySlug`), the page list (`getPages`, which counts each page's translated sections for a non-default locale), the public readers and the section write (`updateSection`) take a locale and default to English; `section-translation.ts` composes a non-default row from its English row and the locale's words. `endpoints/cms/product/` owns `createCmsProductAdminApi` (composed with the storage delete in `apps/admin/src/lib/server/`), `cmsProductTranslationAdminApi` (the per-locale save) and `served-products.ts`, the product reads of the public pages.
- **Consumer apps:** `apps/admin` (authoring, triage, the Languages page at `/languages` on `/api/admin/locales` and `/api/admin/locales/reorder`, the preview of a disabled locale through `/api/admin/locales/[code]/preview`, the page GET and section PATCH under `/api/admin/pages`), `apps/marketing` (public rendering, enabled locales under `/api/public/locales`, eight page-data surfaces under `/api/public/pages/[pageSlug]`, including `site` and `offer`, `/api/revalidate`, and the way into and out of a preview, `/api/preview` and `/api/preview/exit`). Step 0.4b adds the server model and step 0.4d1 the admin forms for every section, which step 0.4d3a puts in every locale: the Pages list and the page editor take `?locale=` (absent means English, an unknown code is a 404 page), share one language switch, show each page's translated count and each section's state (not translated, draft, translated, English is newer) as the server computes them, show the English text beside every word of every form, list rows included (step 0.4d3b: one shared list editor whose rows are added, moved and removed in English only), and offer "Clear translation"; each non-default row of the Languages page links to its Pages list; step 0.4d2 adds the Languages page, where the coach creates, renames, enables, disables, orders and deletes languages and reads each one's translation progress; step 0.4c puts products in every locale: the product page takes `?locale=` and shows the English beside every word and the product's state, the products list shows each product's photo and translated languages, and the Languages page counts the translated products beside the sections. `apps/marketing` serves English at the unprefixed addresses and every other enabled locale under `/{code}`, takes its chrome and page SEO from these sections, and marks the parts served in another language with `lang` (ADR-0048). The rendered offer page arrives in 0.4g.

### Dependencies

- **CMS → IAM:** admin authoring side requires authenticated admin session. The letter about a message reads the name and the address of the head coach from the `User` row, by Prisma (`endpoints/cms/contact/head-coach-recipient.ts`).
- **CMS → external (Resend):** the letter about a message, through `infrastructure/email/`, with the words in `packages/email`.
- **CMS → Billing:** CMS reads `Product` and `Price` to render the storefront and to populate the contact-form program dropdown. See §7.

---

## 3. LMS — Training Plans and Enrollments

**Responsibility:** Training plan metadata, athlete enrollments onto plans, the per-plan calendar of weeks, and the athlete-facing read projections over that tree (the plan timetable). The plan list, the enrollment lifecycle, the plan-detail calendar viewport, the athlete-log write surface, and the athlete plan-timetable read ship; the richer library catalog is not yet part of the live system.

### Aggregates and entities

| Aggregate / entity    | Prisma model     | Role                                                                                                                                                                  |
| --------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------- |
| `TrainingPlan` (root) | `TrainingPlan`   | Coach-owned plan metadata: name, description, status lifecycle `DRAFT → ACTIVE → ARCHIVED`. Soft-deletable.                                                           |
| `PlanEnrollment`      | `PlanEnrollment` | Athlete enrollment onto a plan with `ACTIVE                                                                                                                           | PAUSED | REMOVED` lifecycle. Soft-deletable. |
| `Week`                | `Week`           | Lazily-materialized calendar slot under a plan, keyed by `(planId, startDate)`. Materializes on first note (or first `Day`); an absent row is the normal empty state. |

### Value objects

- `TrainingPlanStatus` (`DRAFT | ACTIVE | ARCHIVED`).
- `EnrollmentStatus` (`ACTIVE | PAUSED | REMOVED`).
- `EnrollmentAccess` (`OPEN | CLOSED`): whether an active enrollment gives the athlete its program. Computed from its subscription and the clock, never stored (§8).

### Invariants

- **Plan ownership.** Every `TrainingPlan` is owned by exactly one `User` via `creatorId`. Authorization routes through `verifyPlanOwnership` in `authz/guards.ts` (creator OR `ADMIN` / `HEAD_COACH`).
- **Plan archive lifecycle.** `TrainingPlanStatus` transitions are gated by the training-plan endpoint code. `ARCHIVED` is terminal until restored.
- **One active enrollment per `(plan, athlete)`.** Enforced by partial unique index `plan_enrollment_unique_active` on `(planId, athleteId) WHERE "deletedAt" IS NULL`.

### Where it lives today

- **DB:** `TrainingPlan`, `PlanEnrollment`, `Week`.
- **Contracts:** `packages/contracts/src/entities/lms/training-plan/`, `lms/plan-enrollment/`, `lms/week/`.
- **API — `api-server`:** `packages/api-server/src/endpoints/lms/training-plan/`, `endpoints/lms/plan-enrollment/`, `endpoints/lms/week/`, and `endpoints/lms/plan-timetable/` (the athlete-facing read projection — a derived view model, not a Prisma aggregate, scoped to the calling athlete's own enrollments). Ownership guards live in `packages/api-server/src/authz/guards.ts`; the gate that decides whether an athlete's enrollment is open lives beside them in `authz/enrollment-access.ts`.
- **Consumer apps:** `apps/platform` exclusively — the coach plan surfaces and the athlete plan timetable (`/athlete`). `apps/admin` does not currently read LMS state.

### Dependencies

- **LMS → IAM:** every LMS aggregate references `User.id`.
- **LMS → Coaching:** plan ownership is by `User`; LMS does not know about action items or coach dashboards.
- **LMS ⇄ Billing:** `ProductPlan` binds products to plans, and `PlanEnrollment.subscriptionId` points at the Billing `Subscription` behind an enrollment (null means coach-granted access). `PlanEnrollment.copiedFromPlanId` names the plan that the enrollment's plan is a personal copy of; it points inside LMS. A paid purchase calls LMS to copy a plan (`copyPlanForAthlete`) and to enroll the buyer (`boardAthlete`), inside Billing's transaction. No LMS or Coaching logic branches on `subscriptionId`. The athlete's timetable, the session detail and the two athlete writes (a performed session, a benchmark result) ask the access gate, `resolveEnrollmentAccess` in `authz/`, which names the subscription fields it needs and answers `OPEN` or `CLOSED` (storefront-billing D-7). The athlete's records page does not ask it: it shows his own past results and, for a benchmark he logged, reads the title, the movements and the loads from the plan. The iOS shim asks it too, before it serves a published day (§8).

---

## 4. Coaching — Coach-Athlete Relationship

**Responsibility:** Everything the coach sees about the athletes they work with, _on top of_ LMS state. Coaching owns profiles (coach and athlete), notes, action items, and the coach dashboard read model.

### Aggregates and entities

| Aggregate / entity                | Prisma model      | Role                                                                                                                                                                                      |
| --------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CoachProfile` (root)             | `CoachProfile`    | Extends `User` with coach-specific fields (bio). Soft-deletable.                                                                                                                          |
| `AthleteProfile`                  | `AthleteProfile`  | Extends `User` with athlete-specific fields (height, weight, health status). **Not soft-deletable.**                                                                                      |
| `CoachNote` (root)                | `CoachNote`       | Hard-deletable free-form text note about an athlete, written by a coach.                                                                                                                  |
| `CoachActionItem` (root)          | `CoachActionItem` | A coaching-workflow signal: health report flags, plus the `MISSED_WORKOUTS` slot (currently a no-op condition until the workout-log surface returns). Mutable `status`.                   |
| `CoachDashboardData` (read model) | _computed_        | Not a Prisma model — computed on each request from assignments + `CoachActionItem` state in `coach-dashboard.ts`.                                                                         |
| `ProfileAxis` (root)              | `ProfileAxis`     | Admin-managed GLOBAL training-classification catalog axis (`key` + `label` + ordered `values String[]`). No owner FK; hard-deletable. A catalog, not a coach-athlete relationship entity. |

### Value objects

- `HealthStatus` (`HEALTHY | INJURED | RESTRICTED`).
- `Gender` (`MALE | FEMALE`).
- `ActionItemType` (`MISSED_WORKOUTS | HEALTH_REPORT`).
- `ActionItemStatus` (`OPEN | RESOLVED`).
- `ActionItemSeverity` (`INFO | WARNING | CRITICAL`).
- `ActionItemResolveReason` (`AUTO_CONDITION_CLEARED | AUTO_ASSIGNMENT_ENDED | MANUAL_CONTACTED`).

### Invariants

- **One profile per user.** `CoachProfile.userId @unique`, `AthleteProfile.userId @unique`.
- **Action item scoping.** `@@index([coachId, status, athleteId])` — every action item belongs to a coach-athlete pair.
- **Coach access to athlete data is mediated by `CoachAthleteAssignment`.** `verifyAthleteBelongsToCoach` checks an active assignment row.

### Where it lives today

- **DB:** `CoachProfile`, `AthleteProfile`, `CoachAthleteAssignment`, `CoachNote`, `CoachActionItem`, `ProfileAxis`.
- **Contracts:** `packages/contracts/src/entities/coaching/`.
- **API — `api-server`:** `endpoints/coaching/` — `coach-profile.ts`, `athlete-profile.ts`, `coach-note.ts`, `coach-action-item.ts`, `coach-dashboard.ts`, `coach-athletes/{index,detail,list}.ts`, `profile-axis.ts` (the `ProfileAxis` catalog — admin CRUD via `profileAxisAdminApi`, coach read/create via `profileAxisPlatformApi.list`/`.create`, and athlete-gated read via `profileAxisPlatformApi.listForAthlete`, which returns only `binding=null` axes). The dashboard returns zero counts for the `workouts*` fields and an empty `progressBuckets` because the workout-log surface is not in the live system.
- **Consumer apps:** `apps/platform` (coach surfaces, plus the athlete profile screen reading the catalog via `GET /api/platform/athlete/profile-axes` → `profileAxisPlatformApi.listForAthlete`) and `apps/admin` (the "Profile Axes" CRUD module reads/writes `profileAxisAdminApi` via `@repo/api-server/coaching`). The admin profile-axes access is a file-precise exception in the `admin-coaching-only-via-user-detail-route` dep-cruiser rule — the three `app/api/admin/profile-axes/*` route files plus the pre-existing `users/[id]` route — NOT a blanket `apps/admin → Coaching` dependency.

### Dependencies

- **Coaching → IAM:** every coach/athlete is a `User`.
- **Coaching → LMS:** reads `TrainingPlan` and `PlanEnrollment` for plan counts on the dashboard.
- **Coaching ↛ CMS / Billing:** no dependency. A paid purchase adds the plan's creator to the athlete's coaches through IAM's `assignAthleteToCoach` (`endpoints/iam/assignment-sync.ts`), which removes nobody.
- **`apps/admin` → Coaching (consumer):** file-precise only — the `users/[id]` admin-user-view route and the three `profile-axes/*` catalog routes, admitted by `admin-coaching-only-via-user-detail-route`. Any other admin file importing coaching is a rule violation, not a silent weakening.

---

## 5. Billing — Products, Prices, Subscriptions, Transactions

**Responsibility:** What users pay for, how much they pay, and the record of those payments. The model is ADR-0044's: Monobank behind a provider-agnostic core, one subscription per user and product, and products bound to training plans. Its W0 schema is in place (migrations `20260928120000_storefront_billing_w0` and `20261008120000_storefront_billing_w0_contract`); its contracts, the payment port with its Monobank adapter and the card-token cipher exist since step 0.5, the subscription state machine since step 1.1a, the athlete's three endpoints (start a purchase, my subscriptions, cancel) since step 1.1b, and the webhook that applies a payment or a refund, with the free product, since step 1.2, the hourly run with the renewals, the grace and the reconciliation since step 1.3a, the billing emails and the athlete's own retry of the stored card since step 1.3b, the orders of buyers without an account since step 2.1a, and the letters in the language of the buyer since step 2.1b. A billing UI does not exist yet. D-numbers from here on refer to `initiatives/storefront-billing/decisions.md`.

> **W0 shipped in two halves (D-18).** The expand half, `20260928120000_storefront_billing_w0`, added the new shapes while `app_products.stripeProductId`, `app_prices.interval`, `app_prices.stripePriceId` and the `PriceInterval` enum stayed in the database, declared with `@ignore`, because the code running in production when it was applied still selected them. The contract half, `20261008120000_storefront_billing_w0_contract`, dropped the three columns and the enum once the expand half was live, added the CHECK on the price amount and switched the user foreign keys of the money ledger to `RESTRICT`. Nothing in the schema refers to Stripe any more.

### Aggregates and entities

| Aggregate / entity            | Prisma model          | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Product` (billing facet)** | `Product`             | **Shared with CMS.** The billing facet is `isActive` plus five relations: `prices`, `plans` (the plan bindings), `subscriptions`, `purchases` and `orders`. See §7.                                                                                                                                                                                                                                                                                                        |
| `ProductPlan`                 | `ProductPlan`         | Binds a product to a training plan with a `delivery`: `JOIN` enrolls the buyer into that plan, `COPY` clones the plan for the buyer and enrolls them into the copy (D-4). A product binds one or more plans.                                                                                                                                                                                                                                                               |
| `Price`                       | `Price`               | An offer on a product: `amountCents`, `currency`, a period (`periodCount` + `periodUnit`) and `autoRenew`. `Price.autoRenew` means the auto-renewing form is offered besides the one-off paid period; `false` sells the price as a one-off period only (D-15).                                                                                                                                                                                                             |
| `Subscription` (root)         | `Subscription`        | One user's access to one product: one row per `(userId, productId)` (D-2), with its `provider`, `status`, current period and grace, cancel and end dates. `Subscription.autoRenew` is the form the buyer chose (D-15). `priceId` is empty only for a `MANUAL` grant (D-17).                                                                                                                                                                                                |
| `Purchase`                    | `Purchase`            | One started purchase or one charge of the stored card: the terms as they were sold, its `kind`, its `stage`, for a charge who started it, Monobank's invoice id, page address and expiry, and `deliveredAt`, the moment its program was delivered. Written before Monobank is called; its `id` is the reference Monobank echoes. A free one has no invoice, and a charge has a page only when the bank asks the athlete to confirm his own attempt.                        |
| `PurchaseOrder`               | `PurchaseOrder`       | A purchase started on the marketing site before anybody is known: the terms as they were sold, the buyer's name, email and language, its `stage`, Monobank's invoice id and the hash of the secret in the return address. It has no user. The confirmed money makes it the `Purchase` of the same id. For an address with a password it only leads the holder through the login to a purchase of his own, which `purchaseId` names. Unpaid ones are deleted after 30 days. |
| `Transaction`                 | `Transaction`         | The record of one payment event with the provider; `kind` says whether it is the initial charge, a renewal, a one-off period or a refund. The application deletes none, and two kinds of row move: a refund that grows rewrites its own amount (the total returned so far), `paidAt` and period dates, and a full refund moves the period dates of the payments that follow. Keyed by `(provider, providerTxId, kind)` and by `idempotencyKey`.                            |
| `BillingWebhookEvent`         | `BillingWebhookEvent` | The ledger of inbound provider webhooks, keyed by `(provider, eventKey)`. An event is recorded before it is processed, so a repeated delivery hits the key; `processedAt` stays empty while it has work left, and `purchaseId` names the purchase, `orderId` the order.                                                                                                                                                                                                    |
| `BillingEmail`                | `BillingEmail`        | One email the athlete is owed, keyed by `eventKey`: its `kind`, the facts for its words, its language, when it lapses, the tries, and its `outcome`, empty while it is owed. It is deleted with its subscription.                                                                                                                                                                                                                                                          |

### Value objects

- `Currency` (`USD | EUR | UAH`); its contract twin is `Currency` in `@repo/contracts/common`, shared by the CMS price and the Billing transaction.
- `PeriodUnit` (`DAY | WEEK | MONTH | YEAR`). With `periodCount` (1 to 365) it makes up a price's period; the contract twin is `Period` / `periodSchema` in `@repo/contracts/common`, rendered by `formatPeriod`.
- `BillingProvider` (`MONOBANK | MANUAL | FREE`). `MANUAL` is a comp or the cohort grant (D-5, D-9); `FREE` covers zero-price products such as the 3-day trial, whose checkout skips the payment provider (D-13).
- `PlanDelivery` (`JOIN | COPY`).
- `SubscriptionStatus` (`ACTIVE | PAST_DUE | CANCELED | EXPIRED`). A trial is a zero-price `FREE` product, not a status (D-13).
- `PurchaseKind` (`NEW | EXTENSION | PAY_NOW | RENEWAL`): what a purchase is to the buyer's own subscription for the product; `RENEWAL` is a charge of the stored card, by the run or by the athlete. `PurchaseStage` (`CLAIMED | OPEN | UNCONFIRMED | CLOSED | PAID`): where its invoice stands; `PAID` means that the payment is applied. `PurchaseOrderStage` (`SIGN_IN | CLAIMED | OPEN | CLOSED | UNCONFIRMED | REFUNDED | PAID`): the same for an order; `PAID` means that it became a purchase. None has a contract twin.
- `ChargeStarter` (`RUN | ATHLETE`): who started a charge of the stored card. `BillingEmailKind` (`ACTIVE | RENEWED | CHARGE_FAILED | LAST_DAY | CLOSED | CANCELED | ENDS_SOON | PROGRAM_CLOSED | NO_PASSWORD`) and `BillingEmailOutcome` (`SENT | LAPSED | GIVEN_UP`). None has a contract twin.
- `TransactionKind` (`INITIAL | RENEWAL | ONE_OFF | REFUND`).
- `TransactionStatus` (`PENDING | SUCCEEDED | FAILED`).
- `amountCents: Int` — the "Money is Integer" invariant.

### Invariants

- **One subscription per user and product.** `@@unique([userId, productId])` (D-2). Buying the same product again reuses the row: the status moves in place and `Transaction` rows keep the history.
- **A price unless the provider is `MANUAL`.** CHECK `app_subscriptions_price_required_check`: `"provider" = 'MANUAL' OR "priceId" IS NOT NULL` (D-17).
- **A period is 1 to 365 units long.** CHECK `app_prices_period_count_check`: `"periodCount" BETWEEN 1 AND 365`, the same bounds as `PERIOD_CONSTANTS` in the contract.
- **An amount is 0 to 99 999 999 cents.** CHECK `app_prices_amount_cents_check`: `"amountCents" BETWEEN 0 AND 99999999`, the same bounds as `PRODUCT_CONSTANTS.MAX_AMOUNT_CENTS` in the contract. One bad row written around the API can no longer turn the storefront into a 500.
- **Price defaults have one source.** The column defaults (`UAH`, 4 weeks, auto-renew offered) equal `PRODUCT_PRICE_DEFAULTS` in `@repo/contracts/cms/product`; a test in `endpoints/cms/product/admin.test.ts` inserts a price the database fills itself and compares it with the constant. Only a create falls back to the defaults: an update must send all five price terms, so it can never reset a stored currency or period.
- **One payable page per athlete and training plan.** A purchase starts under an advisory lock of the athlete, and an open invoice for the same product, or for one that shares a plan with it, is settled before a new one is created. A purchase that adds no plan the athlete does not already pay for is refused (D-27). Held by `endpoints/billing/purchase-claim.ts`, not by a constraint.
- **An account only after the money.** An order creates nothing but itself. The account, the `Purchase` and the `Transaction` are written in one transaction, after a status read confirmed the payment, under an advisory lock of the email address, so two payments of one address give one account and two periods. An account that is there already is used, never doubled. Held by `endpoints/billing/order-conversion.ts` and by `User.email @unique`.
- **An order is a secret between the buyer and the server.** The return address carries a random secret, the database only its hash. Its holder reads the state of the order, corrects the address and asks for the letter again; he gets no session and moves no money.
- **Whoever paid gets the period.** A payment that Monobank took is applied whenever it is told, once, and only after a status read under our own token confirmed it; the period follows the current one while access is open and starts at the payment when it is closed (D-28), or when the period that follows would be over already or our run was more than 48 hours late (D-29). Held by `endpoints/billing/payment-settlement.ts` and `paid-period.ts`.
- **A charge without an answer is not repeated.** A charge of the stored card, the run's or the athlete's, is recorded under the athlete's lock before Monobank is called. While it waits for its answer it blocks a purchase of the same plans and a second charge, and an open page blocks the charge. The hourly run asks Monobank about it. A new charge follows only when, a day later, Monobank's statement shows no trace of the first. In doubt a person decides: until then that period is not charged automatically, but the athlete can buy it himself. Held by `endpoints/billing/renewal-claim.ts` and `reconciliation.ts`.
- **Only a decline opens the grace.** A decline is a failed invoice whose code blames the card or that has no code, a demand for 3-D Secure in a charge of the run, or a row without a card. An outage, a wrong token or any other code opens no grace: the access of an active subscription stays open, and a person is told. A grace that runs already is not prolonged. Held by `endpoints/billing/charge-verdict.ts` and `renewal-decline.ts`.
- **An account without a password is not charged.** When its paid period ends, the renewal goes off for good, the card leaves the row and one letter tells of it (D-34); coming back is a new purchase. Held by `endpoints/billing/renewal-claim.ts`, under the athlete's lock and before anything asks for money.
- **The athlete's own attempt moves only his payment.** In the grace he can have the stored card charged at once, five declined attempts at most; a decline neither prolongs the grace nor moves the run's repeat. A page to confirm holds the end of the subscription and the run's charge for one hour. Held by `endpoints/billing/own-charge-claim.ts` and `confirmation-page.ts`.
- **One email per event.** `BillingEmail.eventKey @unique`. The email is written as owed in the transaction of the event and sent afterwards, so neither exists without the other and a failed send loses nothing. Its language and the title of the product are fixed in that same moment, so every try has the same ones. The letter of a payment that is no charge reads its link, its access and whether a password is missing when it leaves, so the text of a second try can differ.
- **A program that cannot be delivered never rolls the money back.** The payment and the delivery are two transactions; `Purchase.deliveredAt` says that the second is done.
- **A full refund takes back only what its payment bought**, and turns auto-renewal off; a partial one is a record (D-28).
- **A free product is given once per user and product**, by the transaction's key `free:<userId>:<productId>`.
- **One purchase per invoice.** `Purchase.providerRef @unique` and `PurchaseOrder.providerRef @unique`, empty until Monobank answers. An order and the purchase it became share the id and the invoice.
- **One transaction per provider transaction and kind.** `@@unique([provider, providerTxId, kind])`: a Monobank refund lives on the invoice id of the payment it reverses (D-17).
- **Idempotency key is unique.** `Transaction.idempotencyKey @unique` and `NOT NULL`.
- **One webhook event per provider and event key.** `BillingWebhookEvent` `@@unique([provider, eventKey])`.
- **A plan binds to a product once.** `ProductPlan` `@@unique([productId, planId])`; the same plan may sit under several products.
- **Our own subscription id.** `Subscription.id` is a cuid; the provider's subscription id, when there is one, lives in `providerSubscriptionId @unique`.
- **Billing history pins the catalog.** `productId` and `priceId` of `Subscription`, of `Purchase` and of `PurchaseOrder` are `ON DELETE RESTRICT`, so a product or a price with subscriptions, purchases or orders cannot be hard-deleted. The admin product delete is a soft delete and never reaches this constraint.
- **The money ledger outlives its user.** `Subscription.userId`, `Purchase.userId` and `Transaction.userId` are `ON DELETE RESTRICT`, so a user with any of them cannot be hard-deleted. The admin user delete is a soft delete and never reaches these constraints; the seed's `clearAll` and the billing test fixtures delete the ledger rows first.
- **Deleting a subscription never deletes an enrollment.** `PlanEnrollment.subscriptionId` is `ON DELETE SET NULL`, indexed but not unique: one subscription feeds every enrollment its product creates.
- **The card token stays on the server, encrypted.** `Subscription.cardToken` holds AES-256-GCM ciphertext under `BILLING_ENCRYPTION_KEY`, a key of its own (D-20, amending D-17), bound to the subscription's `userId` as associated data, so a ciphertext copied to another user's row does not decrypt; the token is decrypted only in the process that charges or forgets the card. It never enters a contract, a mapper or an API response (`subscriptionSchema` has no `cardToken` key, pinned by a test). The webhook ledger stores a body only after its signature was verified, with every `cardToken` replaced by a marker; the token is taken from a status read and never from a body, and `BillingWebhookEvent.error` and log lines carry our own codes, never the text of a Prisma or Postgres error. There is no wallet column either: the wallet id sent to Monobank is the platform `userId` for a signed-in athlete and the id of the order for a buyer from the site, and nothing needs it afterwards.
- **Money is integer.** All monetary amounts are `Int` in cents/kopeks.

### Where it lives today

- **DB:** `Product` (billing facet), `ProductPlan`, `Price`, `Subscription`, `Purchase`, `PurchaseOrder`, `Transaction`, `BillingWebhookEvent`, `BillingEmail`, the `PlanEnrollment.subscriptionId` and `copiedFromPlanId` columns, and the enums above. Migration `20260928120000_storefront_billing_w0` laid them and `20261008120000_storefront_billing_w0_contract` dropped the Stripe-era columns; `20261227225222_storefront_billing_purchases` added `Purchase`, and `20261228034658_storefront_billing_payments` four nullable columns: `Purchase.deliveredAt`, `Transaction.paidAt`, `BillingWebhookEvent.purchaseId` and `PlanEnrollment.copiedFromPlanId`; `20261228150512_storefront_billing_renewals` added the kind `RENEWAL`, `Purchase.checkedAt`, `Purchase.failureCode` and `Subscription.nextChargeAt`; `20261229181203_storefront_billing_emails` added `BillingEmail` and `Purchase.startedBy`; `20261231040827_storefront_billing_orders` added `PurchaseOrder` and `BillingWebhookEvent.orderId`, and lets an invitation have no issuer; `20261231144152_storefront_billing_buyer_language` added `BillingEmail.locale`, the email kind `NO_PASSWORD` and, on the account, `User.locale` and `User.isNameFromPurchase`. The three CHECKs are hand-written SQL because Prisma cannot declare them. `billing-schema.invariants.test.ts` and `purchase-record.invariants.test.ts` in `packages/api-server/src/endpoints/billing/` prove each constraint against a real database.
- **Contracts:** the billing entities live in `packages/contracts/src/entities/billing/` (`@repo/contracts/billing/{subscription,purchase,transaction,product-plan}`). The price shape stays in `packages/contracts/src/entities/cms/product/` until step 3.1, and `Currency` and the period value object (`PeriodUnit`, `periodSchema`, `formatPeriod`) live in `packages/contracts/src/common/`.
- **API — `api-server`:** `endpoints/billing/`, exported as `@repo/api-server/billing`: `billingPurchaseApi` (start), `billingOrderApi` (the orders of the site: start, state, address, letter, and the way of an account holder), `billingSubscriptionApi` (list, cancel), `billingRetryApi` (retry), `billingWebhookApi` (receive), `billingRunApi` (run) and `billingEmailApi` (send the owed emails after an answer); its README describes them. The admin product form writes the active price through `endpoints/cms/product/admin.ts` (§7). The payment port and its one Monobank adapter live in `infrastructure/payment/`, with `getDefaultPayment` building the default instance on first use, so that a server without the Monobank variables or the card-token key runs, refuses only a priced purchase, an order, a retry and the webhook, and charges nobody; the `monobank-*` files are private to that directory by the dep-cruiser rule `api-server-payment-vendor-is-private`, for the imports dependency-cruiser sees (type-only ones escape it; `infrastructure/payment/README.md` has the caveat). The rules that keep LMS, Coaching, IAM, Storage and the mobile-compat shim out of Billing refuse `infrastructure/payment/` and the `billing` and `monobank` env modules as well. `apps/platform` may import the `endpoints/billing` barrel and nothing else of Billing (`platform-no-cms-billing`), and only from the `route.ts` files under `src/app/api/` and their tests, the legacy `v1/` excluded (`platform-billing-only-from-api-routes`). `apps/admin` and `apps/marketing` may import neither the billing endpoints and mappers nor `infrastructure/payment/` (`admin-marketing-no-billing`), and none of the three apps the `billing` and `monobank` env modules (`apps-no-billing-env`). The billing mappers are in `mappers/billing/` (the Prisma-to-contract `CURRENCY_MAP` in `mappers/common/`), the card-token cipher is `endpoints/billing/card-token-cipher.ts`, and the subscription state machine is `endpoints/billing/subscription-state-machine.ts`, which payments reach through `applyPayment` in `paid-period.ts`.
- **Consumer apps:** `apps/platform` through four athlete routes, `POST /api/platform/athlete/purchases`, `GET /api/platform/athlete/subscriptions` and `POST /api/platform/athlete/subscriptions/[subscriptionId]/cancel` and `…/retry`, through the public, signed `POST /api/billing/monobank/webhook`, through the public `POST /api/billing/orders` with `…/status`, `…/email` and `…/letter`, which among browser pages only the marketing site's may call and which no page calls yet, through `GET /api/billing/orders/[orderId]/pay`, where `/athlete/checkout/[orderId]` leads an account holder, through `POST /api/invite/[token]/letter` of the page of a dead link, and through `GET /api/cron/billing`, which Vercel calls every hour with `CRON_SECRET`; the price, through CMS, in `apps/admin` (product form, list, dashboard activity) and `apps/marketing` (storefront card and modal).

### Dependencies

- **Billing → IAM:** every `Subscription`, `Purchase` and `Transaction` keys off `userId`; a `PurchaseOrder` has none. A paid order finds the account of its email address or creates an athlete without a password (`endpoints/iam/account-by-email.ts`), and the letter carries a link to set one, an invitation without an issuer (`endpoints/iam/invite-token.ts`). The first record of a payment writes `User.locale`, the language of the order behind the purchase (`endpoints/billing/buyer-language.ts`); it is the one column of IAM that Billing writes itself, after it holds the links of the account through IAM's functions. A paid purchase assigns the plan's creator as a coach through `endpoints/iam/assignment-sync.ts`, because Billing may not import Coaching.
- **Billing → LMS:** `ProductPlan` references `TrainingPlan`, and `PlanEnrollment.subscriptionId` references `Subscription`. A paid or free purchase enrolls the buyer (`JOIN`) or clones the plan and enrolls them into the copy (`COPY`), through LMS functions that take Billing's transaction. LMS code stays Billing-blind by convention: no LMS or Coaching logic reads the column or the subscription behind it. The reads that ask the access gate in `authz/` (the timetable, the session check behind the session detail and the two athlete writes, and the iOS shim) spread the select it exports and hand the row back to it (D-7).
- **Billing → CMS (rows only):** the product's title. In English it is `Product.title`; for a letter in another language `endpoints/billing/owed-email.ts` reads the title from `ProductTranslation`, by Prisma, when the translation is live and its `MarketingLocale` is enabled, as the site decides it. It imports no code of CMS (§9) and writes nothing there.
- **Billing → external (Monobank):** through the payment port. ADR-0044 (supersedes the implicit Stripe decision of ADR 0014).
- **Billing → external (Resend):** through `infrastructure/email/`, with the words in `packages/email`, a set per language (ADR-0047).

---

## 6. Storage — supporting context (file upload)

**Responsibility:** File upload and deletion for admin-authored media (blog cover images, marketing page hero backgrounds, product photos, review author avatars, profile pictures). Storage is a **supporting context**, not a domain context.

### What it owns

| Shape / symbol                     | Location                                                       | Role                                                                            |
| ---------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `UploadContext` (union)            | `contracts/src/entities/storage/upload/upload.types.ts`        | Names the kind of upload: `avatar`, `blog`, `marketing`, `exercise`, `product`. |
| `UPLOAD_CONFIG`                    | `contracts/src/entities/storage/upload/upload.constants.ts`    | Per-context max size, allowed MIME types, storage-key prefix.                   |
| `uploadImageRequestSchema` + types | `contracts/src/entities/storage/upload/upload-api.schema.ts`   | Zod schema for the route-handler boundary.                                      |
| `storageUploadAdminApi`            | `endpoints/storage/index.ts` (default via `defaultStorage` DI) | Admin-scoped upload/delete API.                                                 |
| `StoragePort`                      | `api-server/src/infrastructure/storage/port.ts`                | The interface — `put(key, file, options?)`, `delete(url)`.                      |
| `createVercelBlobAdapter`          | `api-server/src/infrastructure/storage/vercel-blob-adapter.ts` | The only file in the repo that imports `@vercel/blob`.                          |

### Dependencies

**None inbound from domain contexts.** Storage doesn't know what a `TrainingPlan` is, what a `BlogPost` is, or what a `User` is.

**Outbound:** depends only on `StoragePort` from `infrastructure/storage/`.

This is enforced mechanically by the dep-cruiser rule `api-server-storage-is-leaf` and `contracts-storage-is-leaf`.

### Invariants

- **Vendor isolation.** Exactly one file in the repo imports the vendor SDK: the adapter.
- **Upload config is contract-level.** `UPLOAD_CONFIG[context]` is the source of truth for file size limits and MIME allowlists.
- **`UploadContext` is a closed union.**

---

## 7. Shared entities: the Product model

`Product` is the only entity in the repo that lives in two contexts simultaneously. The table holds both marketing fields and billing fields, and the billing facet adds five relations: prices, plan bindings, subscriptions, purchases and orders.

**How to decide which context owns a read or a write.** The rule is: **does the operation affect money?** If yes, it is Billing. If no, it is CMS.

- Writing `title`, `description`, `features`, the photo or a product's translation → CMS.
- Creating or editing a `Price` (amount, currency, period, auto-renew offer) → Billing.
- Binding a training plan to a product (`ProductPlan` and its delivery) → Billing.
- Writing `isFeatured` → CMS.
- Writing `isActive` → Billing.
- Reading the marketing storefront → CMS.
- Reading the billing catalog → Billing.

The Prisma model does not split. The contracts and the API do, with one exception until the billing admin ships in step 3.1: the admin product form writes the product's single active price through the CMS endpoint `endpoints/cms/product/admin.ts`, using the price shape of `@repo/contracts/cms/product`.

---

## 8. Cross-context invariants

| Invariant                                | Enforced where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Status                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Access = Subscription State**          | `resolveEnrollmentAccess` in `authz/enrollment-access.ts` turns the subscription behind an active enrollment, and the clock, into `OPEN` or `CLOSED`. For a closed plan the web timetable and the session detail answer with the plan's id and title and no program, and the two athlete writes (a performed session, a benchmark result) are refused with 403 `SUBSCRIPTION_INACTIVE`. The iOS app gets an ordinary day that carries a text and no training, on every date for which nothing else is left to serve, when a plan published to the athlete is closed for him and none is open. There the live enrollment on a plan decides, or else the one removed last: a paused or a removed one with a subscription behind it takes the plan's days away without the text, and one without a subscription, or no enrollment at all, leaves them served (storefront-billing D-32). An enrollment without a subscription is coach-granted and open. The enrollment decides, not the role: the coach and admin surfaces do not call the gate, and a coach who rides a plan is gated there like any athlete. | Enforced on the web athlete surface since storefront-billing step 1.1a (ADR-0044, D-7): the timetable, the session detail and the two athlete writes ask the gate. The athlete's records page does not: it shows his own past results and, for a benchmark he logged, reads the title, the movements and the loads from the plan. The iOS shim asks the gate since step 1.4, in `endpoints/mobile-compat/program-access.ts`. |
| **Money is Integer**                     | Every monetary field is `Int @db.Integer`. No `Float` / `Decimal` on money.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Enforced schema-wide.                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Enrollment outlives its subscription** | `PlanEnrollment.subscriptionId` → `Subscription` is `ON DELETE SET NULL`, indexed but not unique: one subscription feeds every enrollment its product creates.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Enforced at the DB since W0.                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Subscription per Product**             | `Subscription` is unique on `(userId, productId)` (D-2). It replaced the per-user key of ADR 0008.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Enforced at the DB since W0; ADR-0008 superseded by ADR-0044.                                                                                                                                                                                                                                                                                                                                                                |

### Per-aggregate DB-enforced invariants

| Aggregate            | Invariant                                            | Constraint                                                              |
| -------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| User                 | One user per email                                   | `email @unique`                                                         |
| Subscription         | One subscription per (user, product)                 | `@@unique([userId, productId])`                                         |
| Subscription         | One subscription per provider subscription ID        | `providerSubscriptionId @unique`                                        |
| Subscription         | A price unless the provider is `MANUAL`              | CHECK `app_subscriptions_price_required_check`                          |
| MarketingPageSection | One section per page, kind and locale                | `@@unique([pageSlug, section, locale])`                                 |
| Product              | One product per slug                                 | `slug @unique`                                                          |
| ProductPlan          | One binding per (product, plan)                      | `@@unique([productId, planId])`                                         |
| Price                | A period of 1 to 365 units                           | CHECK `app_prices_period_count_check`                                   |
| Price                | An amount of 0 to 99 999 999 cents                   | CHECK `app_prices_amount_cents_check`                                   |
| Purchase             | One purchase per Monobank invoice                    | `providerRef @unique`                                                   |
| PurchaseOrder        | One order per Monobank invoice                       | `providerRef @unique`                                                   |
| PurchaseOrder        | One order per secret                                 | `secretHash @unique`                                                    |
| Transaction          | One transaction per (provider, provider TX ID, kind) | `@@unique([provider, providerTxId, kind])`                              |
| Transaction          | One transaction per idempotency key                  | `idempotencyKey @unique`                                                |
| BillingWebhookEvent  | One event per (provider, event key)                  | `@@unique([provider, eventKey])`                                        |
| MarketingBlogPost    | One post per slug                                    | `slug @unique`                                                          |
| MarketingPage        | One page per slug                                    | `slug @unique`                                                          |
| PlanEnrollment       | One active enrollment per (plan, athlete)            | partial unique index on `(planId, athleteId) WHERE "deletedAt" IS NULL` |

---

## 9. Dependency rules — what is allowed to import what

```
IAM        →   (leaf)
LMS        →   IAM
Coaching   →   IAM, LMS
CMS        →   IAM, Billing   (read-only, except the product form's price write, §7)
Billing    →   IAM, LMS
Storage    →   (leaf supporting context)
Mobile-compat → IAM, LMS, Coaching
```

**Forbidden directions:**

- `IAM → any`. IAM is a leaf.
- `LMS → Coaching`, `LMS → CMS`, `LMS → Billing`.
- `Coaching → CMS`, `Coaching → Billing`.
- `CMS → LMS`, `CMS → Coaching`.
- `Billing → CMS`, `Billing → Coaching`.
- `Storage → any domain`.
- `Mobile-compat → CMS`, `Mobile-compat → Billing`. It reads IAM for credentials, Coaching for the publish snapshot and LMS for the enrollments it hands to the access gate; CMS and Billing have no business in a disposable compat shim. Enforced by `api-server-mobile-compat-no-cms-billing`.

The foreign key from `PlanEnrollment.subscriptionId` into Billing does not open `LMS → Billing` for code: no LMS or Coaching logic branches on the column or reads the subscription behind it, and the access gate in `authz/` is the only code outside Billing that interprets it (D-7).

Every cross-context interaction is currently a read, with two exceptions: the product form's price write (§7), and a payment with the delivery of its program, where Billing writes into LMS (the plan copy and the enrollment) and IAM (the coach's assignment, and for a buyer from the site his account and its link). The second goes only through functions that their owners export and that take Billing's transaction, except `User.locale`, which Billing writes itself; `endpoints/billing/README.md` lists them. The ban on `Billing → CMS` is one on imports: the title of a product in the language of a letter is a read of rows (§5). Reads are preferable to writes because they do not require distributed transactions.

---

## 10. Ubiquitous language — domain glossary

| Term                    | Context     | Definition                                                                                                                                                                                                                                       | Not to be confused with                                                                                       |
| ----------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| **User**                | IAM         | The identity record. Every person in the system is a User with a `Role`.                                                                                                                                                                         | Athlete, Coach — those are role-specific profiles attached to a User                                          |
| **Athlete**             | Coaching    | A User with an `AthleteProfile`.                                                                                                                                                                                                                 | User — Athlete is a role, User is the identity                                                                |
| **Coach**               | Coaching    | A User with a `CoachProfile`.                                                                                                                                                                                                                    | Admin — Admin manages the business, Coach manages athletes                                                    |
| **TrainingPlan**        | LMS         | Coach-owned plan metadata with a lifecycle (DRAFT → ACTIVE → ARCHIVED).                                                                                                                                                                          | Product — what an athlete buys; it binds one or more TrainingPlans through ProductPlan                        |
| **PlanEnrollment**      | LMS         | Active/paused/removed link between an athlete and a training plan.                                                                                                                                                                               | CoachAthleteAssignment — that one binds coach to athlete                                                      |
| **Product**             | Billing/CMS | The public-facing purchasable item on the marketing site. Has a slug, a photo, features (each with a stable `id`), prices, a translation of its words per language, and one or more bound TrainingPlans.                                         | TrainingPlan — Product is what athletes buy, TrainingPlan is internal coach metadata                          |
| **ProductPlan**         | Billing     | The binding of a Product to a TrainingPlan. Its delivery says what a purchase does: JOIN enrolls the buyer into the plan, COPY clones the plan for the buyer and enrolls them into the copy.                                                     | PlanEnrollment — the binding says what a purchase does, the enrollment is what it did                         |
| **Price**               | Billing     | A specific monetary offer for a Product: amount in cents, currency, a Period, and whether the auto-renewing form is offered (`autoRenew`).                                                                                                       | Subscription — `Price.autoRenew` is the offer, `Subscription.autoRenew` is the buyer's choice                 |
| **Period**              | Billing     | The length of time one price buys: a count from 1 to 365 of days, weeks, months or years. New prices default to 4 weeks.                                                                                                                         | `PriceInterval` — the dead enum that step 0.3b drops                                                          |
| **Subscription**        | Billing     | One User's paid or granted access to one Product: one row per (User, Product), with a provider and a status (ACTIVE, PAST_DUE, CANCELED, EXPIRED) that changes in place.                                                                         | PlanEnrollment — the enrollment is the athlete's place on a plan; the subscription decides whether it is open |
| **Purchase**            | Billing     | One User's started purchase of a Product at a Price, or one automatic charge of his card: the terms as they were sold and the Monobank invoice behind them. Its stage says whether a payment was applied; a started purchase alone is not money. | Transaction — the payment itself; Subscription — the access it opens                                          |
| **PurchaseOrder**       | Billing     | A purchase that a visitor of the site started, with a name and an email address and without a User. The confirmed money makes it a Purchase.                                                                                                     | Purchase — that one always has a User                                                                         |
| **Transaction**         | Billing     | A single payment event with the provider: an initial charge, a renewal, a one-off period or a refund (PENDING → SUCCEEDED / FAILED).                                                                                                             | BillingWebhookEvent — the provider's notification, not the payment itself                                     |
| **BillingWebhookEvent** | Billing     | An inbound provider webhook, recorded before it is processed. One row per (provider, eventKey), so a repeated delivery is recognized as already received.                                                                                        | RequestIdempotency — that one dedupes client requests by `Idempotency-Key`                                    |
| **CoachActionItem**     | Coaching    | A system-generated task about an athlete (health report, missed-workouts slot).                                                                                                                                                                  | CoachNote — ActionItem is structured and has status, Note is free-text                                        |
| **CoachNote**           | Coaching    | Free-text note a coach writes about an athlete. No status, no lifecycle.                                                                                                                                                                         | CoachActionItem — Note is observation, ActionItem is action                                                   |
| **MarketingPage**       | CMS         | CMS content in JSON sections: public pages home, storefront, about, blog, contact, faq and offer, or the site pseudo-page with no URL.                                                                                                           | —                                                                                                             |
| **MarketingLocale**     | CMS         | A language of the marketing site, keyed by its code. English (`en`) is the default; every other locale lives under `/{code}` and falls back to English per section and product.                                                                  | `DEFAULT_LOCALE` in `@repo/shared` — the `en-US` `Intl` tag of the price formatters                           |
| **Program**             | —           | **Not a term in the codebase.** Marketing copy may say "program" loosely. Do not use "Program" in code — use Product (billing/marketing).                                                                                                        | TrainingPlan, Product                                                                                         |

---

## 11. How to use this document

- **When you add a new endpoint,** identify which context it belongs to first. If it does not fit any of the contexts above, pause — you may be inventing a new context, and that is a conversation worth having.
- **When you add a new contract entity,** put it in the correct context folder (`contracts/src/entities/<context>/<entity>/`) and add its subpath export to `packages/contracts/package.json`.
- **When you find a cross-context import that is not explicitly allowed in §9,** treat it as a bug. `.dependency-cruiser.cjs` enforces them in CI.
- **When product decisions change**, update the affected section here **before** writing code.

## References

- `docs/adr/0005-contracts-first-with-zod.md` — the contract-first discipline this context map reinforces.
- `docs/adr/0007-prisma-client-isolated-in-api-server.md` — the rule that puts all Prisma code in one package.
- `docs/adr/0008-singleton-subscription-invariant.md` — superseded by ADR-0044. It was the canonical example of a context-owned invariant enforced at the DB; W0 retired the per-user key it recorded (§8).
- `docs/adr/0010-bff-via-http-loopback-for-rsc.md` — the reason context-to-context reads go over HTTP today.
- `docs/adr/0044-monobank-provider-and-subscription-per-product.md` — the Billing model §5 describes: Monobank behind a payment port, a subscription per product, products bound to training plans.
- `docs/adr/0045-cms-managed-localization.md` — the CMS locale model §2 describes: a locale catalog, page sections per locale, English the default with a per-section fallback.
- `docs/adr/0046-chrome-and-seo-as-cms-sections.md` — page SEO, shared chrome in the URL-less site pseudo-page, the public offer, English scaffold defaults and revalidation.
- `docs/adr/0047-languages-of-the-platform.md` — the words of the letters and of the pages without a sign-in: a set per language in code, checked against English by the compiler.
- `docs/adr/0049-previewing-a-disabled-language.md` — how the coach looks at a disabled locale on the site: a signed pass and a second set of readers.
- `initiatives/storefront-billing/decisions.md` — the storefront-billing decisions (D-2 to D-34) cited from §3 on.
- `packages/api-server/prisma/schema.prisma` — the physical data reality every context projects from.
