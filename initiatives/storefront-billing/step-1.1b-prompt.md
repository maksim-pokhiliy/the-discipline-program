# Step 1.1b — the purchase endpoints (storefront-billing P1)

Invoke the `/ai-shared:feature` skill with everything below as its argument (calibre: **full**)
and run its pipeline: research → design and plan (STOP at the plan gate and report to the
PLANNER session that spawned you, not the repository owner) → the contract and the spec tests,
which the planner has written by other agents while you wait → implement → internal review with
its one fix pass → a committed local branch. Nothing is pushed and no pull request is opened by
you or by any agent under you. This file is skill INPUT, not a plan override; verify its anchors
against the tree.

## Mission

An athlete signed in to the platform can start a purchase of a product, cancel his subscription
and read his subscriptions. Server only: no screen.

1. **Start a purchase**: the product's price and the form the buyer chose (auto-renewing or one
   paid period) go in, the address of Monobank's page comes out.
2. **Cancel** an auto-renewing subscription: access stays to the end of the paid period.
3. **My subscriptions**: what 2.3 needs to draw the card and the wall, a failed charge included.
4. **The state machine's missing arrow**: a payment on a subscription that still lives (D-26).
5. **The wiring this needs**: the platform's dependency carve-out (SB-42), a payment seam that a
   server without the variables can load (SB-39), the Sentry scrub (SB-40), the lint rule (SB-46).

Not yours: the webhook route, the ledger, applying a payment to a subscription, enrollment and
newcomers, `FREE` purchases (1.2); charges, retries with the stored card, emails, the cron (1.3);
the iOS shim (1.4); checkout for strangers and the return page (2.1); any screen (2.3); the admin
and coach side (3.1, 3.2).

## Read before planning

- `initiatives/storefront-billing/domain-model.md` whole; `decisions.md` D-2, D-3, D-5, D-7,
  D-10, D-13, D-15, D-17, D-20, D-25, **D-26**; `deferred.md` SB-2, SB-38 to SB-42, SB-46, SB-48,
  SB-130, SB-131, SB-133, SB-134; `monobank-notes.md`; ADR-0036, ADR-0044.
- `packages/api-server/src/endpoints/billing/**` and its README;
  `packages/api-server/src/infrastructure/payment/**` and its README;
  `packages/contracts/src/entities/billing/**`; `packages/api-server/src/mappers/billing/**`;
  `packages/api-server/src/authz/enrollment-access.ts`; `packages/env/src/{billing,monobank}.ts`.
- `packages/api-routes/src/**`, `packages/api-server/src/idempotency/**`; the platform's athlete
  routes; the existing advisory locks (`endpoints/cms/product/product-lock.ts`,
  `endpoints/cms/locale/locale-order-lock.ts`) and their race tests.
- `packages/shared/src/sentry/server-init.ts`, `packages/shared/src/logger.ts`;
  `.dependency-cruiser.cjs`; `packages/eslint-config/**`; `docs/BOUNDED-CONTEXTS.md`;
  `docs/planner-discipline.md`; `docs/runbooks/local-stack.md`.

## Facts read from the tree on 2026-12-27

- `defaultPayment` is built when `infrastructure/payment/index.ts` is imported, from
  `monobankEnv`, whose token is required; `card-token-cipher.ts` does the same with
  `BILLING_ENCRYPTION_KEY`. No Vercel project holds these variables.
- `endpoints/billing/` has no barrel and `packages/api-server/package.json` exports no
  `./billing`.
- `Subscription` is unique on `(userId, productId)`. A plan may be bound to several products
  (`ProductPlan` is unique on `(productId, planId)` only), and nothing outside tests writes a
  binding yet. `Transaction.providerTxId` is required, so a transaction cannot be written before
  Monobank has answered.
- `purchase-paid` on an `ACTIVE` or `PAST_DUE` row is refused as `UNAPPLIED_PAYMENT`; on a
  `CANCELED` row it starts a period from its own date.
- `POST /api/merchant/invoice/remove { invoiceId }` was run in the 0.2 spike: it answers
  `success` and the invoice then reads `expired`. The port has no such method.
- `invoice/create` takes `validity` in seconds, 24 hours by default.
- An `Idempotency-Key` does not serialize parallel requests (SB-134).

## Rulings (planner 2026-12-27, inside D-26 and the owner's contour)

- **R1 — who may buy, by the state of his own row for the product.** Read the state as the access
  gate does, by the clock and not by the stored status alone.

  | His subscription to this product                       | A new purchase                                            |
  | ------------------------------------------------------ | --------------------------------------------------------- |
  | none, `EXPIRED`, or closed by the clock                | opens                                                     |
  | `ACTIVE`, auto-renewing (its period's end past or not) | refused: he has it                                        |
  | `ACTIVE`, not auto-renewing, still open, any provider  | opens as an extension: the period follows the current end |
  | `CANCELED`, still open                                 | opens as an extension, so paid days are never lost        |
  | `PAST_DUE`, inside the grace                           | opens as "pay now" with any card, for the period owed     |

- **R2 — programs already paid for inside another product** (owner, 2026-12-27, D-27). Cover is a
  plan bound to another product to which the athlete has a `MONOBANK` subscription that is still
  open; `FREE` and `MANUAL` rows never count. A purchase that adds no plan he does not already pay
  for is refused, and the refusal names the subscription that covers it. A purchase that adds at
  least one plan is sold, and what is already paid for can be shown BEFORE he pays: say at the gate
  which answer carries it. Crediting the rest of the old subscription is a step of its own, not
  yours. A second subscription to the SAME product stays impossible in every case (D-26).
- **R3 — what is for sale.** The product is active and not deleted, has at least one bound plan,
  the price is active and belongs to it, the amount is above zero, the currency is `UAH`, and the
  auto-renewing form is asked for only where the price offers it (D-15). The amount, the currency
  and the period come from the database, never from the request.
  Every bound plan must be deliverable: not deleted, `ACTIVE` for `JOIN`, not `ARCHIVED` for
  `COPY` (its template may be a `DRAFT`). One that is not makes the product not for sale.
- **R4 — two requests never leave two payable invoices.** Parallel requests, a repeated click, a
  second tab and another form or price of the same product are all this case; so are two products where
  R2 would refuse the second. A record of the started purchase is written before Monobank is called; it holds what
  1.2 needs to apply the payment without reading a price again (user, product, price, form,
  amount, currency, period, what the purchase is: new, extension or pay now, our reference,
  Monobank's invoice id, the page address, the expiry). No database lock is held over the network
  call. The same request while its invoice is payable gets the same page back. A different one
  replaces it only after the old invoice is known to be dead; an invoice that turns out paid is
  not replaced. An unknown outcome of `invoice/create` never sent the buyer anywhere, so it does
  not block him; say how such a record is told apart. Bring the mechanism to the gate with its
  interleavings.
- **R5 — a migration is allowed** (owner, 2026-12-27) for that record: additive only, created by
  `prisma migrate dev` on a local database, no change to existing data. Production gets it on a
  separate word of his.
- **R6 — the token stays on his machine.** Without the billing and Monobank variables the platform
  builds, boots and serves everything else; "my subscriptions" and the cancel work; a purchase
  answers a typed 503 that says payments are unavailable, and writes nothing. No default, dummy or
  placeholder value, and no edit of a CI file. A malformed value still fails loudly on first use.
- **R7 — cancel.** Only an auto-renewing `ACTIVE` or a `PAST_DUE` row; what does not renew has
  nothing to cancel, and a repeat answers the current state. Before the cancel the due end event is
  applied, and the write is conditional on the state that was read (README, the six duties). The
  card token leaves our row in the same write. Monobank is NOT called: one card may stand behind
  several subscriptions of one athlete, and removing it at the bank would break the others.
  Say at the gate what a cancel does to a started purchase of the same product.
- **R8 — my subscriptions.** Per row: product id and title, status, the form, the period, the
  grace's end, the cancel and end dates, the price (amount, currency, period), whether access is
  open now, and which actions are open now (cancel, pay). Enough for 2.3 to say "the charge failed,
  pay by <date>". Never the card token, the provider's ids or another athlete's row.
- **R9 — the arrow of D-26 in the pure machine.** A paid purchase on a row that does not renew and
  still lives, `CANCELED` included, extends it from the current end; in the grace it settles the
  owed period. An auto-renewing `ACTIVE` row still answers `UNAPPLIED_PAYMENT`. A repeat never
  extends twice, and the dates of an event are validated at the boundary (SB-133). Nothing calls
  the new arrow until 1.2. Bring the table with every date.
- **R10 — Sentry.** The query of `wallet/card` reaches neither a breadcrumb nor a span, no trace
  header goes to Monobank, and the logger's redaction knows `cardToken`, `merchantToken` and
  `x-token`. Proven by a test through the real SDK options, not by reading them.
- **R11 — the addresses.** The invoice carries a webhook address (the route 1.2 will build, one
  constant) and a return address (an existing athlete page). Both come from the platform's own
  configured URL, never from a request header. Say what Monobank does with a `localhost` webhook
  address, from its docs or as an open point for the owner's check.
- **R12 — refusals** are typed errors with codes a client can tell apart; existing classes first.
- **R13 — documents that become false**: the billing README, the payment README,
  `docs/BOUNDED-CONTEXTS.md`, the two comments of `.env.example` (SB-39), `docs/DEPLOY.md`,
  `packages/env/README.md`.

## Scope fence

- **Touch:** `packages/api-server/src/endpoints/billing/**`, `src/mappers/billing/**`,
  `src/infrastructure/payment/**`, `src/test/**`, `packages/api-server/package.json` (the export),
  `packages/api-server/prisma/schema.prisma` and one new migration, `prisma/seed/clear-all.ts`;
  `packages/contracts/src/entities/billing/**` and that package's exports; `packages/errors/**` and
  `packages/api-client/src/client-error-mapping.ts` if a code is new; `packages/env/**`;
  `packages/shared/src/sentry/**`, `packages/shared/src/logger.ts`; `packages/eslint-config/**` or
  the config the rule of SB-46 belongs to; `.dependency-cruiser.cjs`;
  `apps/platform/src/app/api/platform/athlete/**` (new routes); `.env.example`;
  `docs/BOUNDED-CONTEXTS.md`, `docs/DEPLOY.md`; the one import line of
  `endpoints/coaching/mobile-publish/connections.test.ts` if the lint rule reports it. A direct
  consumer of a granted change may change with it, recorded
  as a `fence` deviation.
- **Do NOT touch:** `packages/api-server/src/endpoints/{lms,coaching,cms,iam,mobile-compat}/**`;
  `apps/platform/src/app/api/v1/**`; `apps/{admin,marketing,storybook}/**`; existing migrations;
  `.github/**`; lockfiles, `pnpm-workspace.yaml` (no new dependency); `initiatives/**`,
  `CLAUDE.md`; any `.env*` other than `.env.example`.

## Sacred

The iOS wire contract and its golden tests · production data · athlete navigation · the
dep-cruiser context rules: the carve-out opens `endpoints/billing` to platform routes and nothing
else, `infrastructure/payment` stays closed to them.

## Acceptance gates (at your final HEAD)

- Vitest with `--maxWorkers=2`: the projects `platform`, `contracts`, `api-routes`, `api-client`,
  and every other one the diff reaches; then the api-server suite on `tdp_test`.
- `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check` on the clean tree, and
  the pre-push gate: `pnpm dep:check`, then
  `pnpm exec turbo run lint check-types --filter="...[origin/main]" --concurrency=1`.
- The platform build with the billing and Monobank variables absent and `SKIP_ENV_VALIDATION`
  unset for them; if other variables make that impossible here, an import test of the new barrel
  without them. The migration applies on an empty database and on one that stands at `main`, and
  Prisma reports no drift.
- Held by spec tests, so each is an acceptance criterion with its edges: every row of R1 with the
  instant of the boundary; R2 with a full and a partial overlap, a cancelled but open cover, an expired cover, a
  `FREE` and a `MANUAL` cover; every clause of R3; R4 under real parallel requests against the
  database with a fake port that counts invoices; a request that tries to set an amount; R6 without
  variables; cancel in every state and repeated; another athlete's subscription is a 404; the
  serialized list holds no secret; the table of R9.
- The branch's file list holds nothing under `initiatives/` or `.feature-dev/`, and no `CLAUDE.md`.
- Your final report proposes the owner's hand checklist: he runs the branch on his machine with
  his test token and has no screen, so give exact commands or a small way to call the endpoints as
  a signed-in athlete, and what the local data must hold (a product with a bound plan and a UAH
  price).

## Environment and standing constraints

- A cloud container: no Docker, no `task`, no `systemd-run`. `export
PATH=/opt/node24/bin:$PATH` first in every shell. Postgres 16 (CI's version) listens on
  127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_shadow`, user and password `postgres`; all of it is
  throwaway. The api-server suite:
  `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter
@repo/api-server test`, one run at a time. While iterating run only the affected files.
- Four cores: one heavy command at a time, `--maxWorkers=2`, turbo `--concurrency=1`. The run is
  stock otherwise. Leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank.
- No comments in code; delete comments in regions you edit. Commitlint: lowercase subject, body
  lines at most 100 characters; never `--no-verify`; no signatures or attribution lines.
- The planner cuts the step branch after the plan gate and commits the contract and the spec tests
  on it. You push nothing.
- The implement agents write and you commit each checkpoint they leave before your next spawn,
  then re-verify file presence after every subagent round. Each helper returns its whole report as
  its last message.
- End every turn declaring where you left the tree.

## Plan-gate report

Bring, each with your recommendation and never as an option list: the record and mechanism of R4
with every interleaving; the migration in prose; the three routes and their shapes; the codes of
every refusal; the lazy seam of R6 and its proof; R7's effect on a started purchase; the table of
R9; the scrub of R10 and its test; the lint rule; the open point of R11; whether one pull request
holds; anything here the tree contradicts. The artifacts carry no code.
