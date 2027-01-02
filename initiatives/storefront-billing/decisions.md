# storefront-billing — decisions

D-numbered ratified decisions. Step-level calls that don't merit a full ADR live here;
cross-initiative architecture calls go to `docs/adr/` (ADR-0044 is this initiative's).
**Promote here at every gate.** This file is the SSOT for "why."

**Status legend:** `RATIFIED` · `OPEN` · `SUPERSEDED`.

## Index

| ID   | Topic                                                                                           | Status   |
| ---- | ----------------------------------------------------------------------------------------------- | -------- |
| D-1  | Monobank is the provider; the billing core is provider-agnostic (ADR-0044)                      | RATIFIED |
| D-2  | Subscription per PRODUCT, not per user; product binds 1..N plans; enrollment carries the sub    | RATIFIED |
| D-3  | Recurring mechanism: own scheduler + merchant-initiated charges on the tokenized card (b)       | RATIFIED |
| D-4  | Delivery lives on the product↔plan binding: JOIN or COPY; plans have no "kind"                 | RATIFIED |
| D-5  | Two purchase forms per price (auto-renew, one-off period); cash is not a flow; MANUAL = comps   | RATIFIED |
| D-6  | No pause                                                                                        | RATIFIED |
| D-7  | Access is resolved per enrollment in `authz/`; a lapse never edits the enrollment               | RATIFIED |
| D-8  | iOS soft wall = a synthetic program DTO with text, no link; sign-in stays open                  | RATIFIED |
| D-9  | Cohort rollout: launch-day MANUAL grant until date X (default launch + 4 weeks)                 | RATIFIED |
| D-10 | Fiscal basket in every invoice payload from day one; the fiscalization switch is Denys's        | RATIFIED |
| D-11 | Coach-side defaults (12 items sent to Denys 2026-09-23) stand unless he objects                 | RATIFIED |
| D-12 | Ukrainian buyer-facing pages + an offer/requisites page are an acquiring precondition           | RATIFIED |
| D-13 | Trial = a zero-price 3-day product (provider `FREE`) bound COPY to a trial template plan        | RATIFIED |
| D-14 | Every local run targets the Docker stack; dev Neon is a read-only reference                     | RATIFIED |
| D-15 | `Price.autoRenew` = the auto-renew form is offered; `Subscription.autoRenew` = the buyer's form | RATIFIED |
| D-16 | The W0 migration refuses rather than guesses; a production-snapshot rehearsal gates the merge   | RATIFIED |
| D-17 | No `walletId` column, plain `cardToken`, nullable `priceId` with a CHECK for non-MANUAL         | RATIFIED |
| D-18 | W0 ships as expand (0.3) then contract (0.3b); production apply is dispatched before merge      | RATIFIED |
| D-19 | While a migration is authored, the executor's databases live in a throwaway container           | RATIFIED |
| D-20 | `cardToken`: ciphertext under its own key, redacted from the ledger, never in stored error text | RATIFIED |
| D-21 | Localization is CMS data: a locale catalog, sections per locale, English unprefixed             | RATIFIED |
| D-22 | 0.4 runs as steps; marketing screens via Claude Design, admin screens specced by the planner    | RATIFIED |
| D-23 | Every product carries a photo                                                                   | RATIFIED |
| D-24 | Translating a section or a product: words are written, the rest is taken from English           | RATIFIED |
| D-25 | The answers of the subscription state machine where `domain-model.md` §2 is silent              | RATIFIED |
| D-26 | One subscription per program; a payment while it lives; the test token stays local              | RATIFIED |
| D-27 | A purchase that overlaps a paid subscription is sold when it adds a program                     | RATIFIED |
| D-28 | Whoever paid gets the period; a full refund takes it back; a repeat brings the copy back        | RATIFIED |
| D-29 | Renewals: one automatic repeat, the price of the sale, a program closed for good                | RATIFIED |
| D-30 | A raised price: the coach chooses on save, present subscribers move with a notice               | RATIFIED |
| D-31 | The athlete's own repeat, the emails around a charge, the notice of a closed program            | RATIFIED |
| D-32 | What the iOS app shows when the coach pauses or removes an athlete who pays by subscription     | RATIFIED |
| D-33 | The site sells, in the program's dialog; the account appears after the payment                  | RATIFIED |
| D-34 | An account without a password by the end of the paid period is not charged again                | RATIFIED |
| D-35 | A buyer without a password is reminded three days before the paid period ends                   | RATIFIED |
| D-36 | The cabinet shows the subscription in the language of the letters                               | RATIFIED |

---

### D-1 — Monobank is the provider; the billing core is provider-agnostic

- **Status:** RATIFIED (owner 2026-09-22; reaffirmed 2026-09-23 after Vladyslav's global-market argument; Denys 2026-09-23: every athlete is in Ukraine).
- **Decision.** Monobank internet acquiring (`api.monobank.ua/api/merchant/*`) is the payment provider. The core (subscription FSM, access resolution, ledger) never imports the vendor: a reshaped `PaymentPort` in `infrastructure/payment/`, exactly one adapter file speaks Mono HTTP, config comes from `packages/env/src/monobank.ts` via DI. `Subscription.provider` is `MONOBANK | MANUAL` today; `APPLE` is reserved for a later IAP adapter.
- **Rationale.** 1.3% vs Apple's 15% on a base that is 100% Ukrainian today; Mono's `interval` takes `4w`, App Store periods cannot; no App Store listing exists to sell IAP through (apex-sunset AS-1); Mono's hosted page serves every device incl. iOS, IAP serves iOS only. Vladyslav's real point — global reach through Apple as merchant of record — is honored as a seam, not a launch requirement.
- **Links.** ADR-0044 (supersedes ADR-0014); `monobank-notes.md`; journal 2026-09-22.

### D-2 — Subscription per PRODUCT; product binds 1..N plans; enrollment carries the subscription

- **Status:** RATIFIED (owner 2026-09-23 — «модель заходит»).
- **Decision.** `Subscription` is unique per `(userId, productId)`, not per user. A `Product` binds one or more plans through `ProductPlan`. A `PlanEnrollment` carries `subscriptionId` (nullable = coach-granted access, see D-7). An athlete who does CrossFit and separately Olympic lifting holds two subscriptions with two charge dates. A "everything included" offer is just a product with several plans.
- **Rationale.** Mirrors how Denys sells (each product has its own price) and how Mono charges (one subscription = one amount + one interval). The alternative "one subscription → many plans" turns the first athlete who adds a second product into cancel + new bundle + new charge date, and forbids pricing a product on its own. ADR-0008's premise ("we are not selling plans a user can stack") no longer holds; it demanded a superseding ADR — that is ADR-0044.
- **Links.** ADR-0044 (supersedes ADR-0008); `domain-model.md`; journal 2026-09-23.

### D-3 — Recurring mechanism: own scheduler + merchant-initiated charges on a tokenized card

- **Status:** RATIFIED (b) — owner 2026-09-25 after the spike and the page facts («по списаниям всё ок. по контуру ок»); P1.3 is specced against (b), the renewal trigger stays pluggable (our cron today, a provider event for a future adapter).
- **Fork.** (a) Mono native subscriptions (`POST /api/merchant/subscription/create` → Mono schedules the charges; `edit` supports only `cancel` with an optional refund; `remove` only before the first payment). (b) Own scheduler: the first payment tokenizes the card (`saveCardData`), each period the platform cron issues `POST /api/merchant/wallet/payment` with `initiationKind: merchant`; every charge is an ordinary invoice (carries `merchantPaymInfo`), retries / grace / 4-week math are ours.
- **Decision.** (b). The spike proved the whole (b) loop in test mode: invoice with `saveCardData` → `walletData.cardToken` → three merchant-initiated charges, each a synchronous 200 `status: "success"` and an ordinary invoice afterwards; the token outlived a native subscription that had shared it. The D-3 lean condition for (a) («native subscriptions carry a fiscal basket AND expose retry semantics AND run in test mode») fails on two of three: (a) does run in test mode, but nothing documents or exposes its retry behaviour on a declined charge (only `summary.totalFailed` exists), and the create payload has no verified place for a fiscal basket. (a) also cannot change amount or interval, has no pause, and one-off periods would need invoices anyway — two charge paths for one product.
- **Consequences.** P1.3 = a cron (admin `vercel.json` already hosts one) that, per ACTIVE auto-renew subscription whose `currentPeriodEnd` has passed, issues one `wallet/payment` under a `RequestIdempotency`-style key, records the `Transaction`, and drives the FSM on the synchronous result (`success` → new period; a refusal of the card → PAST_DUE + grace per D-11 Q4; amended 2026-12-29: anything else keeps the access and is asked about again); the webhook for the same invoice is a confirmation, not the trigger. Card lifecycle (expiry, `DELETE wallet/card` on cancel-at-period-end) is ours. `initiationKind: "client"` (3DS `tdsUrl`) is reserved for a customer-present "pay now" button, not for renewals. Native `subscription/*` stays a reference in `monobank-notes.md`; no adapter method wraps it.
- **Checkout consequences (page facts, 2026-09-25).** Auto-renew purchase = invoice with `saveCardData: { saveCard: true, walletId }` and WITHOUT `allowTokenizationChoice` (the page would show a toggle the athlete can switch off); the recurring-charge consent is stated on our checkout page and in the offer. One-off purchase = the same invoice without `saveCardData`. The card form and the mono app both tokenize (verified, notes item 7) — the two channels Ukrainian athletes actually use; Apple Pay / Google Pay are a production check, and if they do not tokenize the auto-renew invoice is restricted with `paymentMethods: ["pan", "mono", "monopay"]` (verified API parameter) rather than by UI copy; renewals need no 3DS (`merchant` kind), a `processing` + `tdsUrl` reply is handled as a failed renewal.
- **Captured 2026-09-25 (SB-14 tunnel):** the invoice webhook body + `x-sign` (`spike/fixtures/`), and a merchant-initiated charge's webhooks (`processing` → `success`, plain invoice shape). Still unknown: a declined-charge simulation in test mode (notes open item 6) — the FSM branch for it is table-tested, not provider-tested, until prod soak.
- **Amended 2026-11-30 (owner): the real merchant is first checked at 4.2, on his own account.** Denys's acquiring is connected (his cabinet, 2026-11-24). The planner recommended taking his token now for an early probe of (b) on the real merchant, because the plan otherwise first runs a merchant-initiated charge there at the first renewal of a live athlete (4.3). The owner chose a later and fuller check: no token before 4.2, dev and preview on his test token, and at 4.2, before Denys's announcement, a 1-UAH tariff with a one-day period and auto-renewal bought on his own account on production and watched for two days, so checkout, tokenization, the renewal run, the webhook and the FSM all run on the real merchant (SB-113). The same day the docs showed that card tokenization is off by default on a real merchant and is enabled through monobank's customer care (`monobank-notes.md` §A real merchant's defaults); Denys is asked to request it now (SB-112), so 4.2 does not wait on the bank. Residual risk, accepted: a refusal of the merchant-initiated charge itself, which the docs do not gate, surfaces only at 4.2, after P1–P3 are built; the answer then is monobank enabling it, or (a).
- **Links.** `monobank-notes.md` §0.2 spike; `spike/mono-spike.mjs`; deferred SB-1, SB-14; plan 0.2 / 1.3.

### D-4 — Delivery lives on the product↔plan binding: JOIN or COPY

- **Status:** RATIFIED (owner 2026-09-23 — rejected a GROUP/PERSONAL plan kind).
- **Decision.** `ProductPlan.delivery ∈ { JOIN, COPY }`. JOIN: the purchase enrolls the athlete into THAT plan (a shared train on real dates). COPY: the purchase clones the bound plan into a new plan for this athlete (weeks re-anchored to the boarding Monday + k weeks), enrolls them, assigns them to the plan's coach. Plans carry no kind; "personal" is only a plan with one enrollment; a "template" is just a plan Denys keeps in `DRAFT` so nobody enrolls into it directly. "Personal design from scratch" = COPY of an empty plan; "personal from a template" = COPY of a filled one; a self-paced specialized program = COPY with a one-off price.
- **Rationale.** The owner's model: plan entities differ only by how many athletes ride them; a personal/group label is the coach's mental model and must not leak into the schema. What genuinely differs is what a purchase DOES, and that is a property of the binding. Deriving JOIN/COPY from plan status was rejected as magic a coach cannot read. COPY is buildable on existing primitives: `Week.startDate` is an absolute `@db.Date`, `lmsWeekApi.cloneFrom` + `deepCloneSessionsInto` already clone a week's subtree.
- **Links.** `domain-model.md`; athlete-core deferred "auto-create an empty plan on a personal-product purchase" (absorbed); journal 2026-09-23.

### D-5 — Two purchase forms per price; cash is not a flow; MANUAL only for comps and the cohort grant

- **Status:** RATIFIED (owner 2026-09-23 — «не делать второй Excel»).
- **Decision.** Each price is sold two ways at the same amount and period: auto-renew (card stored, charged each period) and one-off period (no card stored; access ends at period end; a reminder email 3 days before with a renew button; the wall afterwards with the same button). In-person athletes pay from their own phone on Mono's hosted page (card, Apple Pay, Google Pay, mono app). `provider = MANUAL` exists only for comp access (the coach's own account, testers, a sponsored athlete — a head-coach action with an end date) and for the launch-day cohort grant. `PriceInterval.ONE_TIME` dies: a price is amount + period + `autoRenew`.
- **Rationale.** "Cash → the coach extends by hand every month" is the Excel this product exists to kill. The one-off form is the honest replacement for cash and also serves athletes who distrust auto-charge; Mono cannot edit a subscription's amount, so one-off buyers also absorb price changes cleanly.
- **Links.** `domain-model.md`; coach-side Q3/Q8 (D-11); journal 2026-09-23.

### D-6 — No pause

- **Status:** RATIFIED (owner 2026-09-23 — moved from Denys's question list into "our decisions").
- **Decision.** There is no paused subscription state. Stopping = cancel (access to the end of the paid period); coming back = a new purchase, which re-boards the same plan via `PAUSED → ACTIVE` on the enrollment. The stored card token makes the return one click.
- **Rationale.** The train does not wait (persona §5.1–5.2); Mono has no pause primitive; a pause state adds an FSM branch for a UX the cancel + renew pair already delivers.
- **Links.** persona open question "pause vs unsubscribe" — closed by this decision; journal 2026-09-23.

### D-7 — Access is resolved per enrollment in `authz/`; a lapse never edits the enrollment

- **Status:** RATIFIED (owner 2026-09-23).
- **Decision.** `resolveEnrollmentAccess` lives in `authz/` (the cross-cutting layer dep-cruiser exempts) and is the ONLY reader of subscription state outside Billing. Rule: enrollment `ACTIVE` AND (no subscription → coach-granted, OPEN · subscription `ACTIVE` → OPEN · `PAST_DUE` with `now < graceEndsAt` → OPEN · otherwise CLOSED). Web athlete reads (timetable, session detail, session access) and the iOS shim (`GET /program`) call it. A lapse changes nothing on the enrollment; a completed cancel or expiry moves the enrollment to `PAUSED`; a new purchase moves it back to `ACTIVE` with the original `boardedAt` (the timetable never shifts — athlete-core D-LAYERS; days missed while closed have simply departed).
- **Rationale.** BOUNDED-CONTEXTS §8 already plans "Access = Subscription State" as a guard; the dep-cruiser comments say "subscription gating is enforced upstream in a guard, not via LMS reaching into Billing". Enrollment stays pure LMS history; Coaching stays Billing-blind and reads payment state through a billing-owned endpoint. "No subscription = open" keeps coach-created enrollments working before the cohort grant and makes a coach grant an explicit, dated MANUAL subscription after it.
- **Amended 2026-12-22 (owner, contour of 1.1a): the enrollment is never edited by a lapse, not even by an expiry or a completed cancel.** The text above contradicted itself: it kept the enrollment on a lapse and paused it on an expiry. A paused enrollment leaves the athlete's list, so the plan would vanish with no word why. Access is computed from the subscription on every request, and a closed athlete's response carries the plan's title and the fact that it is closed, never the program: «платный контент вообще не должен попадать в браузер пользователя без подписки». `PAUSED` stays the coach's own act; a purchase still returns such an enrollment to `ACTIVE` (1.2).
- **Refined the same day (planner, `step-1.1a-prompt.md` R3).** A subscription that does not renew (a one-off period, a `MANUAL` grant, a `FREE` trial) closes at `currentPeriodEnd` by the clock, before any cron writes `EXPIRED`. An auto-renewing one past its period end stays open until its charge has an outcome.
- **Links.** `docs/BOUNDED-CONTEXTS.md` §8; `.dependency-cruiser.cjs` `contracts-lms-no-coaching-cms-billing`; `domain-model.md`; deferred SB-129.

### D-8 — iOS soft wall = a synthetic program DTO with text, no link; sign-in stays open

- **Status:** RATIFIED (owner 2026-09-23 — «это мы сами придумаем»).
- **Decision.** When the identity's linked plan resolves to CLOSED, `GET /program` returns an ordinary 200 program DTO: `isRestDay: false`, one training, one block, one text cell — default (English, Q11): `Subscription inactive. Program access is paused.` (Ukrainian if Denys flips Q11: «Підписка неактивна. Доступ до програми призупинено.»). No URL, no "pay here", no coach contact instruction beyond the text. Sign-in, `GET /user`, catalogs keep working. `MobileLegacyIdentity.isEnabled` is NOT reused for billing — it stays the admin-controlled account switch.
- **Rationale.** The app renders raw text cells and knows only 404 ("no program today" — reads as "the coach forgot") and 403 (sign-out — reads as "wrong password"); a text day is the only byte-faithful way to tell the athlete WHY. Apple 3.1.1 forbids in-app CTAs to outside purchase; a statement of state is not a CTA.
- **Links.** apex-sunset charter "Sacred"; memory `legacy-ios-program-render`; `domain-model.md` §iOS.

### D-9 — Cohort rollout: launch-day MANUAL grant until date X

- **Status:** RATIFIED as the default (owner 2026-09-23; X may be overridden by Denys — Q9).
- **Decision.** On launch day a script grants every existing athlete a `MANUAL` subscription ending at X (default X = launch + 4 weeks) on each plan they ride — including imported iOS athletes, who get a `PlanEnrollment` on the plan their level's GENERAL publish link points to. Denys announces "subscribe on the site before X". At X the grants expire and the gate closes non-payers by itself. Nobody revokes by hand; a repeat grant is a head-coach comp, not a bulk action.
- **Rationale.** Nobody may be kicked by surprise on deploy day; the grant is additive prod data (Sacred); the expiry makes the cutover a date, not a chore.
- **Links.** deferred SB-12; plan 4.1.

### D-10 — Fiscal basket in every invoice payload; the fiscalization switch is Denys's

- **Status:** RATIFIED (owner 2026-09-23 — declined to advise Denys on РРО; the code stays switch-ready).
- **Decision.** Every invoice we create carries `merchantPaymInfo` with a one-line basket (the product title, qty 1, the amount). Whether Denys turns on fiscalization (mono's own ПРРО "Є-Чек", 180 UAH/month) or relies on the art. 9 p. 14 exemption for services paid through payment services is his call after a tax consultation; turning it on later needs no code change.
- **Rationale.** The exemption exists (Law 265/95 art. 9 p. 14; ДПС/НБУ practice lists LiqPay/WayForPay-class services) but the term "сервіс переказу коштів" is undefined in the law and practice varies; the accountant does not know. Sending the basket costs one object per payload.
- **Links.** `monobank-notes.md` §РРО; deferred SB-3.

### D-11 — Coach-side defaults stand unless Denys objects

- **Status:** RATIFIED as defaults (sent to Denys 2026-09-23 15:43) — **answered by Denys 2026-09-24**; the amendments below are the ratified values.
- **Decision (the 12).** (1) prices in UAH per product · (2) period 4 weeks, charge date floats with the period · (3) auto-renew AND one-off on every product, same price · (4) grace 3 days after a failed charge, email at once + a reminder, then closed · (5) cancel = self-serve, access to period end, no refund · (6) a personal product COPIES whatever plan it is bound to — template or empty · (7) no bundles at launch: one product = one plan · (8) comp access: nobody except the coach's own account; others by a dated head-coach grant · (9) cohort: free until X = launch + 4 weeks · (10) no trial · (11) billing emails and screens in English like the platform · (12) a closed athlete keeps profile and records; only the program is walled.
- **Denys's answers (2026-09-24) — amendments.** Q1 UAH ✓ · Q2 4 weeks ✓ · Q3 both forms ✓ · **Q4 grace = 2 days** (his «1–2 достаточно»; we take the upper bound so one reminder cycle fits) · Q5 no refunds ✓ («не видел, чтобы кто-то возвращал») · **Q6 personal products are PER STYLE** — «PRO соревновательный», «PRO для души», «Func BB style» — each its own storefront product bound COPY to its own template plan (D-4 unchanged; the coach still edits the copy afterwards) · Q7 no bundles ✓ · Q8 comps ✓ · Q9 X = launch + 4 weeks ✓ · **Q10 trial = yes**, as a 3-day introductory template («скачал, посмотрел, пощупал») → D-13 · Q11 English ✓ (SB-10 closed) · **Q12 clarified**: a closed athlete (stopped paying, or a one-off period ended) sees NO program at all — neither past nor future days — until they pay again; profile and records stay. Denys's question «есть смысл оставлять видимость старых программ, или это гемор?» is answered: no visibility, and it is the default of the gate, not extra work.
- **Links.** journal 2026-09-23 (verbatim message) · journal 2026-09-24 (answers).

### D-12 — Ukrainian buyer-facing pages + an offer/requisites page are an acquiring precondition

- **Status:** RATIFIED (fact-driven, 2026-09-23).
- **Decision.** Before Denys applies for internet acquiring, the marketing site gets a Ukrainian version of the pages a buyer touches (storefront, checkout entry, contacts, about/offer) plus an offer/requisites page (ФОП ПІБ, ІПН, address, contacts, service description, payment and refund terms). The blog stays English. The requisites are the only content waiting on Denys (SB-4); the mechanism is built without them.
- **Rationale.** mono's connection checklist: «є українська версія сайту · є інформація про компанію, наприклад розділ "Про нас" або оферта · є контакти, чат або форма для зв'язку · товари мають фото, опис і ціну».
- **Links.** `monobank-notes.md` §Connecting a FOP; plan 0.4.
- **Amended by fact, 2026-11-16.** Denys applied on 2026-11-12, before the Ukrainian pages exist, and monobank answered with a softer rule than its checklist: the site must show that the business is of Ukrainian origin in ONE of three ways (a mention such as "Created in Ukraine", a brand story that says so, or a Ukrainian translation or a language switch). The footer now carries "Created in Ukraine." on every page (PR #463, squash `19e625823`, live 08:47Z; SB-97 keeps it through 0.4f), so the application no longer waits for the Ukrainian version. The Ukrainian pages and the offer page stay in the plan for the buyer, not for the bank; the requisites are still Denys's (SB-4), and the offer page is public from 0.4g.

### D-13 — Trial = a zero-price 3-day product (provider `FREE`) bound COPY to a trial template plan

- **Status:** RATIFIED (Denys 2026-09-24, Q10: «можно будет создать пробный / ознакомительный шаблон… на три дня»; owner-planner mapping onto the model).
- **Decision.** A trial is not a subscription status and not a provider feature: it is an ordinary storefront product with a zero price, a 3-day period, `autoRenew = false`, and a COPY binding to a trial template plan Denys keeps in DRAFT. A zero-price purchase skips the payment provider entirely: the subscription is created `ACTIVE` with `provider = FREE` and `currentPeriodEnd = now + 3 days`, the enrollment side effects run as for any purchase, and the athlete lands on the web timetable. Expiry closes access like a one-off period. One trial per account by the `(userId, productId)` uniqueness; repeat trials on fresh emails are accepted as Denys's call. Web-only until the App-Store listing returns (SB-12).
- **Rationale.** `SubscriptionStatus.TRIAL` was removed because a trial modelled as a status leaks into every FSM branch; as a product it costs one enum value and one branch in the purchase path, and Denys can create, price and retire trials from the admin without a developer — the storefront stays fully his.
- **Links.** D-4, D-5, D-11 Q10; `domain-model.md` §4 (FREE); plan 1.2 / 3.1.

### D-14 — Every dev server, test run and migration rehearsal targets the local Docker stack; dev Neon is a read-only reference

- **Status:** RATIFIED (owner 2026-09-24 — «нужно будет развернуть локальный стек в докере, чтобы вся тестовая работа происходила против локального стека»; built and verified 2026-09-25).
- **Decision.** `docker-compose.yml` (project `tdp-platform`, `postgres:17-alpine`, `127.0.0.1:5432`, 512 MB) with three databases: `tdp` for the dev servers and manual tests, `tdp_test` for the api-server suite, `tdp_shadow` for `prisma migrate dev`. `task stack:*` and `task test:api` pass `DATABASE_URL` on the command line, so a task can never drift to whatever `.env` holds (Prisma's dotenv and `process.loadEnvFile` never override an exported variable). The env files carry the local URLs with the Neon dev line commented above them; `.env.example`, README, DEPLOY, ADR-0026 and ADR-0042 point at `docs/runbooks/local-stack.md`. Postgres 17 rather than CI's 16: production Neon is 17.5 and migration rehearsals restore production dumps into the stack, which PG16 `pg_restore` cannot read; CI's 16 stays as the floor (SB-15).
- **Rationale.** Billing work rehearses paths that mutate rows — declined renewals, grace expiry, cohort grants, webhook replays — and dev Neon is shared with preview deploys and already known for pooler flakes and idle drops. Locally the suite runs in 2 min 32 s instead of about ten minutes, which changes how often it gets run.
- **Amendment (2026-09-28, 0.3 review RF-22).** "Read-only reference" describes local work only: no dev server, test run or rehearsal targets dev Neon. Dev Neon stays the database of the Vercel previews and receives every migration by hand after the production apply, because nothing applies it there automatically (`docs/runbooks/db-migrate-dispatch.md`, "After the deploy").
- **Links.** plan 0.0; `docs/runbooks/local-stack.md`; deferred SB-14, SB-15; journal 2026-09-25.

### D-15 — `Price.autoRenew` is the offer, `Subscription.autoRenew` is the choice

- **Status:** RATIFIED (owner 2026-09-28, contour of step 0.3 — «по 2 и 3 ок»).
- **Decision.** `Price.autoRenew = true` means the auto-renewing form is offered for this price, so checkout offers both forms of D-5; `false` means the price is sold only as a one-off paid period (the D-13 trial, the self-paced programs of D-4). `Subscription.autoRenew` records which form the buyer chose.
- **Rationale.** The ratified sketch carries the same boolean on both models, and ADR-0044 §4 says every price is sold both ways while D-13 and D-4 describe prices that are not. Read as "offer" on the price and "choice" on the subscription, all four texts agree, and the admin gets one checkbox instead of a second price type.
- **Links.** `domain-model.md` §1, §4; ADR-0044 §4; D-4, D-5, D-13; `step-0.3-prompt.md`.

### D-16 — The W0 migration refuses rather than guesses

- **Status:** RATIFIED (owner 2026-09-28, with the 0.3 contour).
- **Decision.** The first statement of `storefront_billing_w0` is a guard that raises when the database holds a `ONE_TIME` price, any subscription row or any transaction row; `MONTHLY` and `YEARLY` prices convert to `1 MONTH` and `1 YEAR` with `autoRenew = true`, and the currency of an existing row is never touched. A rehearsal on a clone of a production snapshot is a merge gate.
- **Rationale.** A one-time price has no period, and a Stripe-era subscription or transaction has no provider: any conversion would be an invention written into production. Production on 2026-09-28 holds 4 products, 4 active `MONTHLY` / `USD` prices, no Stripe ids, no subscriptions and no transactions, so the guard passes today and protects against a row added before the apply.
- **Verified mechanics (Prisma 6.1.0, Postgres 17.10).** A migration file without transaction-control statements applies atomically; a `RAISE EXCEPTION` surfaces verbatim in `migrate deploy`; an explicit `BEGIN; … COMMIT;` around the file masks the error, and the inner pair Prisma emits around an enum swap commits everything before it. The migration therefore carries no transaction control at all.
- **Links.** charter "Sacred"; `docs/runbooks/local-stack.md`; `step-0.3-prompt.md`; journal 2026-09-28.

### D-17 — No `walletId` column, plain `cardToken`, nullable `priceId`

- **Status:** RATIFIED (planner ruling inside the owner-approved contour, 2026-09-28).
- **Decision.** The wallet id sent to Monobank is the platform `userId`, so no column stores it. `Subscription.cardToken` is plain text. `Subscription.priceId` is nullable, and a CHECK constraint keeps it mandatory for every provider except `MANUAL`. `Transaction` is unique on `(provider, providerTxId, kind)` instead of `providerTxId` alone.
- **Rationale.** A stored wallet id can only drift from the user it belongs to. The card token is a bearer scoped to our merchant token; encrypting it with a sibling environment key in the same process adds no boundary. A comp or a cohort grant has no price, and a fake price reference would corrupt the answer to "what did they pay". A Monobank refund lives on the original invoice id, so the refund row shares `providerTxId` with the payment it reverses.
- **Revisit at 0.5 (0.3 review RF-4b, SB-19).** The rationale weighed theft of the stored value and missed the log path: Postgres prints the failing row in the detail of a CHECK or NOT NULL violation, and that text reaches Prisma's error message, the application log and the server log. The same token sits in the raw webhook body the ledger stores. The column stays text either way, so nothing in W0 changes; the owner decides at 0.5 between encryption at rest, redaction, or both.
- **Links.** D-3, D-9; `monobank-notes.md` §0.2 spike; `step-0.3-prompt.md`.

### D-18 — W0 ships as expand (0.3) then contract (0.3b)

- **Status:** RATIFIED (b) — owner 2026-09-28, at the triage gate of the 0.3 internal review: «ок, делаем всё по твоим рекомендациям».
- **Fork.** (a) One destructive migration in the 0.3 PR, as the approved contour said. (b) Step 0.3 expands and converts and keeps `app_products.stripeProductId`, `app_prices.interval`, `app_prices.stripePriceId` and the `PriceInterval` type, dead but declared; the production apply is dispatched on the PR branch before the merge (`gh workflow run db-migrate.yml --ref <branch>`); step 0.3b drops the dead columns once 0.3 is live.
- **Decision.** (b).
- **Rationale.** A merge starts the Vercel builds and `db-migrate.yml` at the same moment and nothing orders them. Prisma selects columns by name, so under (a) either the old code meets a schema without the columns it selects, or the new code meets a schema without the columns it needs, on the public storefront and in the admin. The window is minutes when both pipelines are healthy and unbounded when the migration fails or waits. Under (b) the old code never notices the expand, and a failed apply happens before any code ships. The cost is one six-statement PR.
- **The price of (b), named by the 0.3 review (RF-3).** In the window between the dispatch and the deploy the old code does not fail, it writes: a price created or edited there lands beside the defaults of the new columns and no error says so. The cure is procedural — the catalog is frozen for the window and a consistency query runs before the merge and after the deploy (`docs/runbooks/db-migrate-dispatch.md`). A trigger or a dual write would be a bridge, and the initiative builds none.
- **Amendment (2026-09-29, independent review IR-1).** "Dead but declared" was not enough: a declared field is selected on every read and its static default is written on every create, so the code of 0.3 would have failed the moment 0.3b dropped the columns. The three fields carry `@ignore` from 0.3 on. That removes them from the generated client, needs no migration and leaves the drift check unchanged. Proven on a database with the columns already dropped.
- **Links.** `.github/workflows/db-migrate.yml`; `docs/runbooks/db-migrate-dispatch.md`; plan 0.3 / 0.3b; `step-0.3-prompt.md`; ADR-0044 (amended 2026-09-28).

### D-19 — While a migration is authored, the executor's databases live in a throwaway container

- **Status:** RATIFIED (planner ruling at the 0.3 plan gate, 2026-09-28; refines D-14).
- **Decision.** An executor that authors or iterates on a migration runs every database command — migrate, the suite, the scratch proofs — against its own throwaway Postgres container (`postgres:17-alpine`, 512 MB, a free port, the stack's init directory mounted so `tdp` / `tdp_test` / `tdp_shadow` exist). The shared stack receives the migration once, in its final form, from the planner before the owner's browser pass. The rehearsal on a clone of `prod_snap` is the planner's; the executor never opens the snapshot.
- **Rationale.** The stack is shared with the owner's parallel sessions. A migration that changes between review rounds leaves a checksum mismatch in `tdp` and `tdp_test`, and the only cure is a reset that wipes the owner's local data. The auto-mode classifier refused the executor's first attempt at a proofs script as a modification of a shared resource; the refusal was right about the risk.
- **Mechanics.** Task targets take the port as a variable after the task name (`task stack:migrate TDP_DB_PORT=<port>`); the environment-prefix form does not override a Taskfile variable.
- **Links.** D-14; `docs/runbooks/local-stack.md`; journal 2026-09-28 (plan gate).

### D-20 — `cardToken`: ciphertext under its own key, redacted from the ledger, never in stored error text

- **Status:** RATIFIED (owner 2026-09-29, contour of step 0.5 — «ок по всем рекомендациям»); amends D-17, closes the question SB-19 reopened.
- **Decision.** `Subscription.cardToken` stores AES-256-GCM ciphertext produced by the token cipher keyed by `BILLING_ENCRYPTION_KEY` — a key of its own, never `MOBILE_PUBLISH_ENCRYPTION_KEY`; the token is decrypted only in the process that charges or forgets the card. The webhook ledger stores the body with `walletData.cardToken` replaced by a fixed marker, and only after the signature was verified on the raw bytes: the stored copy is for audit, never for re-verification, and a replayed ledger event never writes `cardToken`. `BillingWebhookEvent.error` and every log line carry our own message and codes, never the text of a Prisma or Postgres error. The column stays `String?`. Step 0.5 lays the key, the generalized cipher and the billing instance; step 1.2 applies the redaction and the error rule at the ledger write.
- **Rationale.** D-17's argument stands: the token is a bearer scoped to our merchant token, so the stored value alone charges nothing. What D-17 missed is the log path (0.3 review RF-4b): Postgres prints the failing row in the detail of a constraint violation, that text reaches Prisma's message, Sentry and the Vercel logs, and a dump or a local restore (`prod_snap`) carries the column too. With ciphertext in the column every one of those surfaces carries a value that is useless without a second secret from a different store; the redaction covers the raw webhook body the ledger keeps, and the error rule covers the one place the row text could still be written on purpose. The cost is one environment variable and a call on write and on read.
- **Consequences.** `BILLING_ENCRYPTION_KEY` in the platform Vercel project and in the local env files before 1.1 (SB-39); no key rotation story, as for the mobile-publish key — a change of key re-encrypts every stored token by a script. `walletData.maskedPan` is not a secret and may be stored.
- **Amendment (2026-09-30, independent review of 0.5, IR-24).** The billing cipher instance binds the platform `userId` as associated data: `encryptCardToken(token, userId)` / `decryptCardToken(payload, userId)`. A ciphertext moved between two subscription rows (a database write, a copy bug) no longer decrypts, so a renewal can never charge another person's card from a swapped value. The mobile-publish instance passes no associated data and its stored format stays byte-identical (pinned by a known-answer test against the pre-0.5 cipher). Taken now because no row existed yet; later it would have needed a re-encryption script.
- **Links.** D-17; deferred SB-19, SB-39; `step-0.5-prompt.md`; `packages/api-server/src/endpoints/billing/README.md`.

### D-21 — Localization is CMS data: a locale catalog, sections per locale, English the default on unprefixed URLs

- **Status:** RATIFIED (owner 2026-10-16, contour of 0.4: «было бы круто сделать локализацию частью CMS, чтобы Ден мог сам добавлять языки и переводы», then «деление будет каким скажешь»).
- **Decision.** A language is a row of `MarketingLocale` (`code` as the primary key, two or three lowercase letters; `name`; `isEnabled`; `sortOrder`), created by the coach in the admin. English (`en`) is the default locale by a code constant and by a row the migration inserts; it cannot be disabled or deleted. Every page section exists once per locale (`MarketingPageSection.locale`, unique on `(pageSlug, section, locale)`); the public read of a non-default locale takes a section from its own row when that row is active, parses and is non-empty, otherwise from the English row under the same conditions, otherwise `null`. The marketing site serves English on today's unprefixed URLs and every other enabled locale under `/{code}/…`; a disabled or unknown code is a 404. Everything a buyer reads is CMS data or an `Intl` result: page SEO texts become a `seo` section per page (the `MarketingPage.seoTitle` / `seoDesc` columns retire, SB-49); navigation labels, footer, lead form and error-page strings live in a `site` pseudo-page; the offer page is a CMS page (`offer`: hero, requisites as label-value rows, terms as heading-paragraph blocks); product title, description and features get a `ProductTranslation` row per locale that the public read overlays on the English base. Prices and periods format with the page locale and `currencyDisplay: "narrowSymbol"` (`₴1,500.00` / `1 500,00 ₴`, `4 weeks` / `4 тижні`) — the SB-18 ruling. Not translated by design: the blog (charter), reviews (quotes), the organization structured data; regional variants (`pt-BR`) are out of scope.
- **Amended 2026-10-16 (planner ruling R14 during the 0.4a review stage).** A new locale is created disabled: `MarketingLocale.isEnabled` defaults to `false`, `createLocale` takes no flag, and the coach enables the language from the Languages list once it is translated. The default locale is the one exception (inserted and re-created enabled). Without this a language the coach has just added is public the moment 0.4f ships, and a buyer who picks it reads the whole site in English through the fallback.
- **Rationale.** The repository already keeps every buyer-facing string in CMS sections, so the owner's direction lands on the existing pattern instead of a message-file library the coach cannot edit. A language is a row, not a deploy; a half-translated page is a normal state that the fallback keeps readable; the unprefixed default keeps every existing URL and its search ranking. Section-level fallback (not field-level) because list sections cannot merge field by field and a mixed section reads worse than a whole English one.
- **Consequences.** The site's fonts must cover Cyrillic (Barlow has none, SB-50 — the designer's call). The admin editor shows the English value beside every translated field. The platform's public checkout (2.1) reads the `site` strings through the public endpoint, never through a CMS import (dep-cruiser `platform-no-cms-billing`). The old admin section upsert names the superseded unique key, so the 0.4a dispatch window freezes the pages editor for its minutes. The mobile app is untouched.
- **Links.** D-12; ADR-0045 (0.4a); deferred SB-4, SB-18, SB-25, SB-49, SB-50; `step-0.4a-prompt.md`; the design briefs `design-0.4-*.md`.

### D-22 — 0.4 runs as seven steps; the marketing screens are designed in Claude Design before they are built, the admin screens are specced by the planner

- **Status:** RATIFIED (owner 2026-10-16: «я не хочу чтобы шаги были гигантскими, поэтому дели хоть на 2, хоть на 4, хоть на 10»; «все доработки UI идут через дизайнера по твоему промпту - ты пишешь, я несу, маякую тебе когда дизайнер закончит»; «шрифт - это вопрос к дизайнеру»).
- **Decision.** 0.4a, 0.4b, 0.4c are server steps (schema, contracts, endpoints, route handlers, tests, documents) that run while the designer works; 0.4d and 0.4e are the admin screens, 0.4f and 0.4g the marketing site, each built from a Claude Design prototype the planner briefed (`design-0.4-admin-pages-editor.md`, `design-0.4-admin-languages.md`, `design-0.4-admin-product.md`, `design-0.4-marketing-storefront-uk.md`, `design-0.4-marketing-offer.md`; one brief per prototype because the owner's workspace is one page per prototype). The owner carries the admin briefs first, so Denys can translate before the public site exists; the prototypes are read through DesignSync and distilled into `design-0.4.md` before the UI prompts are written; the designer owns the type pairing. Every run is CAPPED while the owner's parallel session shares the host.
- **Amended the same day (owner: «дизайн для админки делай сам, я посмотрел и там не должно быть ничего нового, паттерны уже есть. тем более дизайна админки у нас нет, мы его сочиняли на ходу. а вот маркетинг промпты несу дизайнеру»).** The admin has no design of its own, so the planner specs 0.4d and 0.4e himself from the patterns already in `apps/admin` (DataTable list pages, the accordion section editor, `FormCard` forms); the three admin briefs stay in the initiative as the planner's UI specs and are not carried anywhere. Only the two marketing briefs go to Claude Design. The execution order becomes a → b → d → c → e → f → g: the admin editor lands right after the sections it edits, so Denys translates while the product steps and the marketing prototypes are still in flight.
- **Amended 2026-11-02 (owner accepted the planner's contour of 0.4d: «в остальном контур я принял»).** 0.4d runs as three steps with one delivery PR each: 0.4d1 the forms of the new sections on the existing editor (English only), 0.4d2 the Languages page with the translated-sections count on the admin locales read, 0.4d3 the locale switch, the English reference and the section states in the page editor. Forms first because the reference presentation of 0.4d3 is applied to every form at once, and because the offer and the page SEO become fillable before the public pages that read them. The execution order becomes a → b → d1 → d2 → d3 → c → e → f → g. The admin briefs stay as written; each step's prompt names the design tasks it takes from them.
- **Amended 2026-11-08 (owner, on the planner's 0.4d3 contour: «делим на два - как ты рекомендуешь», then, after D-24 moved the English reference into the first half, «здесь решение твоё»).** 0.4d3 runs as two steps with one delivery PR each: 0.4d3a the locale in the editor (the switch, the section states, the per-page progress, "Clear translation", the "Translate" link from Languages, the editor lifecycle debts) with D-24's registry and save rule for every section and the English reference in every form that is not a list; 0.4d3b the six list sections (`home:whyChoose`, `about:journey`, `about:credentials`, `faq:content`, `offer:requisites`, `offer:terms`) through one shared list editor with the English reference per row. The planner kept the split after D-24: 0.4d3a alone is larger than 0.4d2, and the shared list editor is a new abstraction over six copies that deserves its own review; the registry and the save rule cover the lists from 0.4d3a, so 0.4d3b only renders. Between the two the list sections are translatable without the reference beside their rows; the coach starts translating after 0.4d3b. The execution order becomes a → b → d1 → d2 → d3a → d3b → c → e → f → g.
- **Amended 2026-11-25 (owner, on the planner's 0.4c contour: «ок, склеиваем шаги, хорошая идея»).** 0.4c and 0.4e run as one step with one delivery PR: product translations and the product photo, the server and the admin together (`step-0.4c-prompt.md`). The server half alone changed nothing the coach could see, and the shape of its admin API depends on the form it serves (one save per language or one for all), so a separate server step would likely have been reworked by 0.4e; one migration, one review and one browser pass instead of two. The size is that of 0.4d2 or 0.4d3b, below 0.4d3a. The execution order becomes a → b → d1 → d2 → d3a → d3b → c (with e) → f → g.
- **Consequences.** Nothing is visible after 0.4a and 0.4b; the first visible change is 0.4d in the admin, the first public change 0.4f; P0 closes with 0.4g. The designer's turnaround bounds only the public site, not when Denys starts translating.
- **Links.** D-21; `plan.md` P0; memory `ui-via-designer`.

### D-23 — Every product carries a photo

- **Status:** RATIFIED (owner 2026-10-16: «фото добавляем»).
- **Decision.** `Product.imageUrl` (nullable) uploaded through the admin product form with the existing Vercel Blob flow (ADR-0013), rendered on the storefront card, in the product details dialog and in the storefront structured data. A product without a photo saves and renders; the admin marks it as incomplete.
- **Rationale.** Monobank's internet-acquiring checklist reads «товари мають фото, опис і ціну» and the product had no image field at all (found at the 0.4 contour). Adding it beside the translations (0.4c, 0.4e, 0.4g) costs a column and a control; finding out at the application whether mono insists would cost a release.
- **Amended 2026-11-25 (the 0.4c contour; the planner's rulings, and the owner's word on the browser gate: «фото грузим в прод и затем удаляем»).** The photo is one per product and shared by every language: no translation stores an image. It is uploaded under its own `product` upload context and validated as an uploaded Blob URL. The Blob file of a stored photo is deleted only after the save that replaces or removes it has committed, never when Remove is clicked (the SB-92 hazard: a Remove followed by no save would leave the product pointing at a deleted file); a file uploaded and never saved is litter, not damage. The admin imposes no crop and no aspect ratio before the storefront card that decides it exists (0.4g, the designer's); the rendering on the card, in the dialog and in the structured data stays 0.4g's. The local admin's Blob token writes to the production store, so the owner's browser pass uploads there and the planner deletes the test files after the pass.
- **Links.** D-12; D-21; `monobank-notes.md` §Connecting a FOP.

### D-24 — Translating a section or a product: the words are written, the rest is taken from English

- **Status:** RATIFIED (owner 2026-11-08: «нужно либо убрать предзаполнение, либо различать предзаполнение и заполнение юзером», then «да» to the planner's proposal).
- **Decision.** Every string field of every section schema, list rows included, is either a **word** (a visitor reads it: titles, texts, labels, button texts, requisite labels and values, terms, years, everything not listed as shared) or **shared** (never language-dependent: links, image URLs, icon names, row ids), by a registry in the contracts package beside `SECTION_SCHEMAS` that a test keeps exhaustive. In a non-default locale the shared part of a section is read-only and always the current English: its shared fields and, for a list, its structure (the rows, their ids and their order; rows are added, removed and moved in English only). Every non-default save is written by the server with the English row's shared values and row set and the locale's own words matched by row `id`. A section that is not translated opens with its words empty and the English beside each. It saves at any time; the server makes the saved row live (`isActive`) only when every word whose English counterpart is non-empty is written, and keeps it otherwise as a draft: shown in the editor, not served (the site falls back to English for that section), not counted. A translated section opens with its own words; an `English newer` section can be saved unchanged to confirm it, which also brings the current English links and images. "Translated" stays the public reader's predicate: a section is translated when the site would serve the locale's own row.
- **Rationale.** The fallback is per section (D-21), so the locale's row is served whole. An empty form would make the coach re-enter every link, image and icon, and one he forgets is a broken section served silently; a form filled with English would let a section saved with one field rewritten count as translated while the rest stays English, so the progress would read 35 of 35 on half-English pages, a risk for the acquiring review that needs Ukrainian pages (D-12). Highlighting fields equal to their English was rejected: brand names, numbers and addresses match legitimately, and an honest count would need a second notion of "translated" beside the reader's, the defect SB-55 recorded. Splitting the fields by kind gives the coach the links and images for free and makes the count mean every word written.
- **Amended the same day (owner: «да, принимаю», after a second side review found that a translated section re-saved after an English image change kept the old image, because its form opened with its own values).** The shared part became read-only in non-default locales and written from English on every save, list structure included; the first wording ("shared fields taken from English, editable") let a re-save write the stale values back.
- **Amended again the same day (owner, after a third side note that a long section — the FAQ, the offer terms, the lead form texts — could only be saved in one sitting: «ограничение "сохранить только полную форму или никак" нам не нужно»).** A non-default section saves at any time; completeness decides only whether the row is live. A draft is the row with `isActive = false`, the flag the public reader and the count already require, so no column is added; the server computes completeness in the same write from the registry and the English row. A translated section re-saved after its English gained a word goes back to draft, so the localized page falls back to English for it instead of showing an empty word.
- **Amended at the 0.4d3a plan gate, 2026-11-08 (owner «да на оба» to the planner's two recommendations; the rest the planner's).** Row identity: only `home:whyChoose` rows carry an `id`; `about:journey`, `about:credentials`, `faq:content`, `offer:requisites` and `offer:terms` have none, so "words matched by row `id`" held for one list of six. Until 0.4d3b the server matches a list row's words by `id` where the registry names one and by position otherwise; 0.4d3b gives every list row an `id` before the coach translates (SB-91: the item schemas, the registry, an `id` minted for every added row, and a one-off additive production write of ids into the English list rows, the owner's word given), so no translation is stored by position on production. Until then the list forms keep their add, remove and move controls outside English and a move there shifts words by position; no interim guard (the owner's standing rule: no temporary patch where the proper fix is scheduled), and the coach translates after 0.4d3b (D-22). A non-default save with no word written stores exactly `{}` (not translated, not a draft); "Clear translation" is that save, on drafts too. A non-default read or write creates the page's missing English rows exactly as opening the page in English does, so the English reference and the completeness check always have an English row (a virtual English row would make the first English open mark every translation of the page `English newer` falsely). The Pages list counts a page's served sections (translated and `English newer`), the Languages count's predicate.
- **Consequences.** A later English change to a link, an image or a list's rows reaches the locale when the coach saves that section again, and the `English newer` mark is the signal; until then the locale's page shows the previous ones (SB-90 records the automatic alternative). A language-specific link or image is not possible by design. Internal links stored as `/storefront` must point into the visitor's locale on a localized page; that belongs to the marketing renderer of 0.4f (SB-89), not to each section. The first proposal of the contour ("an untranslated section opens filled with English", the planner's recommendation and the owner's first answer «заполненный») is superseded by this decision before any code.
- **Links.** D-12; D-21; D-22 (amended 2026-11-08); deferred SB-55, SB-89, SB-90, SB-91; `step-0.4d3a-prompt.md`, `step-0.4d3a-implement-prompt.md`; `design-0.4-admin-pages-editor.md` tasks 2 and 3.
- **Confirmed at the 0.4d3a browser gate, 2026-11-16 (owner: «оставляем как есть»).** He asked whether a link or an image should be editable from every language and change for all of them at once; the planner advised against it (an edit made in a hidden draft language would change the live English site, and the rule cannot reach list rows, which are shared too: a row added from a translation would be an empty row on the English site), and he kept the rule: what is not a word is changed in English only. A link from the "Change it in English" hint to the same section in English stays an idea for later, not a debt.
- **Extended to products, 2026-11-25 (the 0.4c contour; owner: «Сохранение отдельно на каждый язык - да»; on feature ids: «я бы добавил id, но окончательное решение делегирую тебе, приму любое», and the planner ruled for ids).** A product's words are its title, its description and the text of each feature; its slug, price, visibility flags, photo and the features' ids and order are shared and edited in English only. Every feature carries a stable `id`, and a translated word belongs to it, never to a position (SB-91's lesson; the planner had first proposed pairing by position because production holds four products of up to four features, and the owner answered that products and features are unbounded). A translation is one per product and language, saved on its own, written by the server from the English product at the save, live only when every word whose English is non-empty is written and a draft otherwise, and absent while no word is written ("Clear translation" removes it). The site serves a product from its live translation whole, or in English whole (D-21's fallback, per product), and serves a live translation as it was stored, as it does a section. The states are a section's; `English newer` moves when an English word or the feature list changes, never on a price, flag, slug or photo change. The Languages page counts the translated products beside the sections (a side note the owner forwarded the same day: the count is what the coach enables a language by, so it must not read complete while the product cards would still be English; the honest count is this decision's own rationale), and a language with a translated product cannot be deleted.

### D-25 — What the subscription state machine answers where `domain-model.md` §2 is silent

- **Status:** RATIFIED by the planner at the plan gate of 1.1a, 2026-12-22, inside D-7 and D-11 and under the owner's veto; the owner was told the same day. The two money questions it leaves open are his: SB-130 before 1.2, SB-131 at the contour of 1.1b.
- **Decision.** The machine is a pure function of a state and an event. It answers with the next state or with a refusal of four kinds: `STALE` (a repeat, or an event of a period already behind; amended below for payments), `NOT_DUE`, `NO_TRANSITION`, `UNAPPLIED_PAYMENT` (money arrived and moved nothing, so the caller never drops it).
  - A cancel during the grace makes the row `CANCELED`, and access ends at once: a cancelled subscription is open to `currentPeriodEnd`, which the grace has already passed. The grace is time to collect a payment, not a paid period.
  - The grace is 48 hours from the instant of the declined charge. Both boundaries, the period's end and the grace's end, belong to the closed side.
  - A renewal counts by when it was paid, not by when we heard of it, and only from `ACTIVE` or `PAST_DUE`.
  - A purchase on an `ACTIVE` or `PAST_DUE` row is refused as `UNAPPLIED_PAYMENT`.
  - **`STALE` on a payment says only that the row does not move** (amended after the first review of 1.1a, 2026-12-22). The machine compares periods and knows no transaction, so a second real payment whose webhook arrives out of order answers `STALE` too. The caller settles by its own ledger: a transaction already recorded and applied needs nothing; any other payment is treated as `UNAPPLIED_PAYMENT`. For the other events `STALE` needs nothing.
  - `endedAt` is the instant access closed, not the run of the cron that noticed it. `graceEndsAt` is set only while `PAST_DUE`, `endedAt` only while `EXPIRED`; `canceledAt` survives the expiry and is cleared by a purchase.
- **Rationale.** The row stores no event id, so a repeat is recognised by its period. A refusal is a value and not an exception, because a repeated webhook is normal and money without a home is not.
- **Consequences.** The callers of 1.1b to 1.3 owe the machine six things, listed in `packages/api-server/src/endpoints/billing/README.md`. The one easiest to forget: before a purchase or a cancel on a row the gate already closes and that is not `EXPIRED` yet, apply `period-ended` or `grace-ended` first; it also keeps `endedAt` at the instant access closed. The newest: a `MANUAL` or `FREE` row is created with `autoRenew: false`, or it never ends by itself. The cancel dialog of 1.1b says "access ends now" when the athlete is in the grace.
- **Links.** D-2, D-3, D-7, D-11 (Q4, Q5), D-15; `domain-model.md` §2; deferred SB-130, SB-131.

### D-26 — One subscription per program; what a payment does while it lives; the test token stays local

- **Status:** RATIFIED (owner 2026-12-27, ahead of the contour of 1.1b).
- **His words.** «соглашусь. только нужно учесть, что в проекте может быть сколько угодно тренировочных программ […], и каждая из них оплачивается отдельно, каждая должна быть доступна юзеру для покупки и естественно для каждой своя отдельная подписка. неудачное списание должно быть юзеру видно - на почту и в интерфейсе, нужно предлагать обновить способ оплаты, где он сможет ввести новую карту либо повторить ещё раз с текущей […]. второй раз на одну программу подписка не может быть оформлена.» On the token: «локально».
- **Decision.**
  - Every program is sold and subscribed to apart, and their number has no limit (D-2 stands). A second subscription to the same program is never opened.
  - An auto-renewing `ACTIVE` subscription opens no checkout. Where the subscription does not renew, a new payment extends the same row: the period is appended to its current end.
  - A declined renewal is shown to the athlete by email and in the interface, with two ways out: pay with a new card, or retry the current one.
  - The owner's personal monobank token stands in his local environment only, neither in preview nor in production.
- **Consequences.** The payment seam reads its environment eagerly at import, so a platform route that imports it needs a form that starts without the variables and refuses a purchase. A live request to monobank is made on the owner's machine only.
- **Links.** D-2, D-5, D-15, D-25; deferred SB-39, SB-131.

### D-27 — A purchase that overlaps a paid subscription is sold when it adds a program

- **Status:** RATIFIED (owner 2026-12-27: «да, берём»).
- **Fork.** One plan may be bound to several products (D-2), so a program can be inside two of them. (a) Refuse every overlap. (b) Sell whatever is asked for. (c) Refuse only a purchase that adds nothing.
- **Decision.** (c). A purchase whose every program the athlete already pays for is refused, and he is shown the subscription that covers it. A purchase that adds at least one program is sold, and he sees before paying what he already has. The rest of the old subscription is credited in a step of its own, before 3.1 makes such products possible (SB-140).
- **Rationale.** (a) was the planner's first proposal and it forbids the upsell: whoever has one program could not buy the bundle. (b) charges twice for the same thing, which comes back as refunds and chargebacks. A `FREE` or a `MANUAL` subscription is no cover: a trial or a gift must not stop a sale.
- **D-3 was asked again and stands:** renewals are our own charges on a tokenized card, not monobank's native subscriptions.
- **Links.** D-2, D-3, D-26; `step-1.1b-prompt.md` R2.

### D-28 — Whoever paid gets the period; a full refund takes it back; a repeat purchase brings the copy back

- **Status:** RATIFIED (owner 2026-12-28: «Согласен», to the five recommendations of the contour of 1.2; `step-1.2-gate.md`).
- **Decision.**
  1. A payment monobank took is never left without its period, whenever it is told: after a cancel, on an old page, a second time, late. The period is added to the end of the current one, or runs from the payment when access is already closed. A cancel made after the payment keeps auto-renewal off.
  2. A full refund made in monobank's cabinet takes the paid period back at once and turns auto-renewal off. A partial one is only recorded.
  3. A repeat purchase of a `COPY` product brings the athlete's earlier copy back with its history, and the coach goes on in it. A finished program gets no new weeks until the coach adds them.
- **Rationale.** The buyer sees one simple rule, and nobody has to sort such payments by hand. Refusing the money after it was taken would mean a refund and a letter for each case.
- **Consequences.** It settles SB-130 and the owner's half of SB-141. The state machine of 1.1a changes for these payments.
- **Links.** D-4, D-5, D-26; deferred SB-130, SB-141; `domain-model.md` §4 and §5.

### D-29 — Renewals: one automatic repeat, the price of the sale, and a program that is closed for good

- **Status:** points 1 to 3 RATIFIED (owner 2026-12-28, contour of 1.3; `step-1.3-gate.md`). Points 4 to 7 are not confirmed by him: 4 to 6 answer his two questions of the same message; they were told to him as the rule the work starts with, he has not confirmed them, and he may change them.
- **Decision.**
  1. A period that ended is charged by a scheduled run every hour. A declined charge is repeated once by the platform, 24 hours after the decline and inside the 48 hours of grace.
  2. A subscriber pays the terms he bought: the amount and the period of his latest paid purchase, whatever the price row says now.
  3. A product taken off sale (`isActive: false`) goes on renewing. Only new purchases stop.
  4. A program that is closed for good is not charged for. There is no field for it, and none is added: a product is closed when it is deleted, when it has no program left, or when a program that the subscriber gets from it is deleted or archived. For a personal program that is his own copy, not the template. The access stays to the end of the paid period and then ends without a grace.
  5. A product of several programs, one of them closed: nobody is charged the full price for less. The renewal stops until the coach takes the closed program out of the product, which is his way to say that the rest is still sold at this price.
  6. (Amended by D-30.) A raised price reaches new buyers only. Moving the present subscribers is an act of the coach, announced by email at least 30 days ahead with a way to cancel: step 3.1 (SB-160).
  7. An athlete whom the coach removed from the program is not charged again, as if the program were closed for him; a pause by the coach does not stop the charges. If our run stands still for more than 48 hours, the days that passed are free and the new period starts at the payment. (Added at the plan gate the same day by the planner; told to him, open to his change.)
- **Rationale.** Money is never taken for something that is no longer given, nor more than the buyer agreed to; both come back as chargebacks. The rule reads states the coach already sets.
- **Links.** D-3, D-11, D-25, D-26, D-28; deferred SB-16, SB-113, SB-160.

### D-30 — A raised price: the coach chooses on save, and present subscribers move with a notice

- **Status:** RATIFIED (owner 2026-12-29: «на 1 и 2 - принимаю, включаем и подходит», where 2 is this scheme). It amends D-29.6. Design: `design-3.1-price-raise.md`.
- **Fork.** (a) A raise reaches new buyers only, for ever. (b) It reaches everybody at once. (c) A checkbox beside the price field. (d) A question at the moment a changed price is saved.
- **Decision.** (d).
  1. When the product has renewing subscribers, saving a raised price shows how many it touches and asks: new buyers only, or everybody. The coach decides. Present subscribers can also be moved later.
  2. Present subscribers who are moved get an email at least 30 days ahead, with a way to cancel. Silence is consent. The new price applies from the first charge on or after the date.
  3. A lowered price reaches everybody from the next charge.
  4. An athlete who pays with a new card in the grace days pays his own terms, not the price on sale, until his move date (1.3b).
  5. A renewal waits for an open payment page for one hour at most. After the period ended, no new page of a product that shares a program is opened until the charge was attempted (SB-164).
  6. The offer text, which promises that the price of an active renewal does not change, is corrected before the first sale, and a lawyer should see the wording.
- **Rationale.** (a) harms the business, in the owner's words. (b) takes more money from a card than its holder agreed to. (c) is easy to miss, and the choice changes real charges.
- **Links.** D-3, D-26, D-29; deferred SB-16, SB-160, SB-164, SB-169, SB-170.

### D-31 — The athlete's own repeat, the emails around a charge, and the notice of a closed program

- **Status:** RATIFIED (owner 2026-12-29, contour of 1.3b: «да» to 1, 3 and 4, «да, берём 5» to 2, «ок» to 5 and 6; `step-1.3b-gate.md`). It amends D-29.4 in its point 5.
- **Decision.**
  1. The athlete's own repeat comes on top of the automatic one of D-29.1. It moves neither the automatic repeat nor the end of the grace. Once he has paid, no automatic repeat follows.
  2. His repeats are limited: the next one only after the last one has an answer, and at most five in a grace; then a new card is the way.
  3. The grace has two emails: at the decline, and after the automatic repeat was declined, with the hour the access closes. His own declined repeat brings none, because he sees the answer.
  4. Every successful renewal brings an email with the amount and the date of the next charge.
  5. A program that is closed for good (D-29.4 and 5) is noticed three days before the period ends. The email goes out and auto-renewal goes off in the same moment. A program that comes back before that is not noticed by anybody; one that comes back later is bought again.
  6. In the grace a new card is accepted for a product that is off sale too, on the subscriber's own terms (D-30.4), unless the program is closed for good.
- **Rationale.** The period is 28 days, so the date of the charge moves and an unannounced debit is easy to dispute. Card schemes charge a merchant for repeating a declined card too often. The renewal of a product off sale goes on with the old card, and a new card in the same days should not end it.
- **Links.** D-11, D-26, D-29, D-30; deferred SB-165, SB-166, SB-167, SB-169.

### D-32 — The iOS app after the coach paused or removed an athlete

- **Status:** RATIFIED (owner 2026-12-30: «да, делаем» to the table of `step-1.4-gate.md`, contour of 1.4). It completes D-7 and D-8 for the app, which reads its days by level or by athlete and never looked at an enrollment.
- **Fork.** (a) As today: a paused or removed athlete goes on seeing trainings in the app, and an athlete whose access closed for want of a payment gets them back when the coach removes him. (b) The text of the wall. (c) "There is no program for today", for an enrollment tied to a subscription alone.
- **Decision.** (c). The newest enrollment of the athlete on a program decides, a removed one included; in the code, the live one, or else the one removed last, which is the same row in every state that the application writes. None, or one without a subscription: the training, as today. With a subscription: open, the training; closed, the text of D-8; paused or removed by the coach, "There is no program for today". A pause that ends, an athlete whom the coach adds again and a new purchase bring the trainings back.
- **Rationale.** On the web the program disappears in both cases, and the app says the same with words it has. Nobody who has no subscription notices a change, the athletes without an enrollment included (SB-11).
- **Links.** D-7, D-8, D-9, D-11; deferred SB-11.

### D-33 — The site sells, in the program's dialog; the account appears after the payment

- **Status:** RATIFIED (owner 2026-12-31, the thread about buying without an account: «да» to the layout below). It replaces "checkout on the platform" of `domain-model.md` §4 and §8 and of the first wording of 2.1, and Q11 of D-11 for what a buyer reads.
- **Fork.** (a) A public page `/subscribe/<program>` on the platform. (b) The dialog of the program card on the marketing site. (c) A host of its own, `checkout.`.
- **His words.** «интуитивно кажется, что продавать должен маркетинг сайт, а не платформа». On (a) with a confirmation screen after the sign-in: «зачем платформе вообще что-то знать про оплату и какое-то подтверждение? на платформе тренер пишет программы для атлетов, атлеты их выполняют».
- **Decision.** (b).
  1. The dialog takes the way to pay, the name and the email, and sends the buyer to monobank's page. The payment module stays where it is, in `packages/api-server`, behind the platform's routes: the site asks the platform's server for a payment and holds neither the merchant token nor billing code, so the dependency rules stay.
  2. An email that has an account is asked to sign in. After the ordinary sign-in page of the platform he goes to monobank's page at once: no payment or confirmation screen on the platform. A program he already pays for brings him back to the dialog, which says so.
  3. The account is created after the payment. Before it there is an order with a name and an email, and an unpaid order is deleted (30 days, the planner's number). His reason: whoever changes his mind would leave a junk account.
  4. The page after the payment is on the site too: where the letter went, and a way to fix the address. A buyer who had an account goes on to the platform.
  5. A wrong address that was noticed later goes through the contact form, so the form has to email the head coach, and the admin has to be able to change a user's email. Neither exists today (SB-181, SB-182).
  6. The platform keeps two things about payments: whether the access is open (the wall, D-7, whose button of 2.3 leads to the site's dialog) and the subscription card in the athlete's profile (2.3), because cancelling takes a sign-in.
  7. Emails follow the language of the purchase: «купившему на украинском я бы слал на украинском - принято». The platform gets a base for languages without a CMS, and single pages in Ukrainian by default. Later it goes the way of the site, with the set of languages and the words of each in the admin (the owner, the same day: «просто учти это»), so the base must let both move there.
  8. The dialog opens with auto-renewal chosen («автопродление»).
- **Rationale.** The cards, the texts and the direct links to a program are on the site. A separate host would be a fourth app that cannot see the platform's sign-in, and it adds no safety, since the card is typed on monobank's page. The platform's part is six thin routes, so moving later is cheap.
- **Consequences.** What is "already paid" inside a bundle (D-27) has no screen before the payment; there are no bundles before 3.1, which decides it (SB-179). A free program is not sold to a stranger until then (SB-180).
- **Links.** D-5, D-7, D-11, D-12, D-13, D-27; `design-2.2-purchase.md`; plan 0.4f2, 2.1, 2.2, 2.3.

### D-34 — An account without a password by the end of the paid period is not charged again

- **Status:** RATIFIED (owner 2026-12-31, the decision card of 2.1a, SB-183: «Остановить»).
- **Fork.** (a) Stop the renewal of an account that still has no password when its paid period ends. (b) Go on charging, since "Forgot password" lets him in.
- **Decision.** (a), by the example of the card: he bought on 1 January for 1000 UAH, there is no password by 29 January, so there is no second charge and a letter is sent.
- **Rationale.** Since D-33 an account appears after the payment and gets its password from a letter. Whoever never opened that letter never opened the program, and a second charge for it ends in a refund.
- **Consequences.** The renewal stops for good and the stored card is dropped; coming back is a new purchase. The letter after the purchase says that without a password the subscription will not renew. The rule holds for every subscription that renews by itself, however the account appeared (the planner's reading, 2.1b).
- **Links.** D-3, D-29, D-33; SB-183; plan 2.1b.

### D-35 — A buyer without a password is reminded three days before the paid period ends

- **Status:** RATIFIED (owner, 2027-01-02: «добавить»).
- **Decision.** Three days before the end of a paid period, a buyer whose account still has no password gets one letter: set a password, or the subscription stops. Nothing else of D-34 changes.
- **Rationale.** D-34 is told once, in the letter after the purchase. The next letter comes when the subscription has already stopped: the card is dropped and the program has to be bought again.
- **Links.** D-34, D-31; plan 2.1d.

### D-36 — The cabinet shows the subscription in the language of the letters

- **Status:** RATIFIED (owner 2027-01-02, the decision card: «Как в письмах»).
- **Fork.** (a) The language of the letters. (b) English, like the rest of the cabinet.
- **Decision.** (a). Who bought in Ukrainian reads in Ukrainian the subscription card, the dialog about cancelling and the closed program. The rest of the cabinet stays English for now.
- **The planner's reading.** The line about an overdue payment on the timetable goes with them. The language is `User.locale`, read by the rule of the letters (`letterLanguageOf`), so an athlete who never bought reads English.
- **Rationale.** These screens are about money and cancelling, and our letters lead to them. A Ukrainian letter about a failed payment should not end on an English screen.
- **Links.** D-33.7, ADR 0047; `design-2.3-subscription-answer.md` holds every string in both languages; plan 2.3.
