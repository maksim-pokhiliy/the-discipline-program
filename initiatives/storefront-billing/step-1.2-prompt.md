# Step 1.2 — the webhook and applying a payment (storefront-billing P1)

The input of the `/ai-shared:feature` pipeline, calibre **full**. The planner orchestrates its
stages; an agent that reads this file does the one stage it was given, spawns nobody, commits
nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

A payment that monobank took becomes access to the program, without a person in between.

1. **The webhook route** at `BILLING_WEBHOOK_PATH`: only a genuine message is believed, and a
   payment is recorded and applied exactly once however often and in whatever order it is told.
2. **Applying a payment**: the subscription opens or grows by the paid period, and the card of an
   auto-renewing buyer is stored encrypted.
3. **The program**: the shared group (`JOIN`) or a personal copy (`COPY`), and the coach's
   assignment, in the same transaction.
4. **A refund** made in monobank's cabinet takes back what it paid for.
5. **A zero-price product** (`FREE`, D-13) is given at once, without monobank.

Not yours: emails, charges of a stored card, the grace, the cron (1.3); the iOS shim (1.4); a
purchase without an account and the return page (2.1); any screen (2.3); the admin and coach side
(3.1, 3.2). Newcomers' accounts and invites moved to 2.1.

## Read before planning

- `initiatives/storefront-billing/`: `domain-model.md` whole; `decisions.md` D-2 to D-5, D-7,
  D-13, D-15, D-17, D-20, D-25 to **D-28**; `deferred.md` SB-19, SB-26, SB-38, SB-41, SB-43, SB-45,
  SB-48, SB-130, SB-133, SB-141 to SB-150; `monobank-notes.md`; ADR-0036, ADR-0044.
  These files are newer on `main`: read them with `git show origin/main:<path>`.
- `packages/api-server/src/endpoints/billing/**` and its README, above all "What the purchase
  endpoints leave to 1.2"; `src/infrastructure/payment/**` and its README, above all the webhook
  rules and "Outcomes that stay unknown"; `src/mappers/billing/**`; `src/authz/enrollment-access.ts`;
  `packages/contracts/src/entities/billing/**`; `packages/env/src/{billing,monobank}.ts`.
- The LMS pieces a purchase drives: enrollments, `lmsWeekApi.cloneFrom`, `deepCloneSessionsInto`,
  the coach's assignment (`endpoints/coaching/**`), the week and Monday helpers.
- Every existing public or signature-checked route, the rate limiter, `packages/api-routes/src/**`,
  the platform's `proxy`; `packages/shared/src/sentry/**`; `docs/BOUNDED-CONTEXTS.md`,
  `docs/planner-discipline.md` (d), `docs/runbooks/local-stack.md`.

## Rulings (the owner's are D-28; the rest are the planner's, 2026-12-28)

- **R1 — what is believed.** The signature is checked over the raw bytes. It proves monobank's key
  and not our merchant, so money moves on what monobank answers to OUR token: a first `SUCCEEDED`
  or `REFUNDED` of an invoice is confirmed by `fetchPurchase`, whose amount, currency and reference
  match the purchase record. A signed webhook with our reference and an unknown invoice id grants
  nothing (SB-41, a merge gate). Say at the gate whether every payment is confirmed that way or only
  an invoice our record does not know, with the cost of each.
- **R2 — the ledger first.** A verified body is stored once, by a key taken from the body, with the
  card token replaced by a marker, before anything is applied. A body that did not verify leaves no
  row. A delivery whose work failed is worked again by the next one, and a replay never takes a card
  token from the ledger. `error` and the logs hold our own words only (D-20).
- **R3 — what the route answers.** 200 once the message is recorded and needs no redelivery; a
  refusal for a forged one; a failure that a redelivery can mend answers with an error, because
  monobank tries at most three times. What it never delivers again must not be lost: a paid
  invoice that no webhook told about is applied when the athlete's next start finds it paid.
  Say which other door exists before the cron of 1.3.
- **R4 — order.** `processing` never follows `success`; equal dates are ranked by status; a refund
  that is told before its payment ends in the same state as the right order.
- **R5 — whoever paid gets the period** (D-28.1). Decided by the subscription as it stood at the
  payment's instant, worked out from its dates: open then, the grace included, the period follows
  the current end; closed then, it starts at the payment. This holds for a payment on a `CLOSED`
  or an `UNCONFIRMED` purchase, a second payment, and one on an `ACTIVE` row that renews itself,
  which grows by the period and goes on renewing. A cancel made after the payment stands: the
  period is added, the row stays cancelled, no card is kept. The form of a purchase (auto-renewing
  or not) applies to every other row it revives or extends. The machine's arrows change with a table that shows every
  date; the same rule closes the late renewal of SB-130 in the machine, for 1.3 to call.
- **R6 — the period.** Its length comes from the purchase record. A calendar unit counts in
  `Europe/Kyiv` and keeps the local time of day; a month that has no such day ends on its last
  day. Bring the drift (31 January, 28 February, 28 March) to the gate with a recommendation. The
  dates are fixed once, with the transaction.
- **R7 — a refund** (D-28.2). Full: the period it paid for goes at once, whether it is the running
  one, a later one or an earlier one that another period already follows; paid days of OTHER
  payments are not lost; auto-renewal goes off and the card leaves our row. Partial: a record only.
  Say how full and partial are told apart in what monobank sends, from its docs and our captures; one that cannot
  be told is recorded, changes no access and reaches us as an error.
- **R8 — the program.** `JOIN` and the coach's assignment by `domain-model.md` §5. `COPY`: a new plan of the source's
  creator, `ACTIVE`, its weeks re-anchored to the Monday of the boarding week, then enrolled as
  `JOIN`. A repeat brings the athlete's earlier copy of the same source back, with its history
  (D-28.3); say how that copy is found, and what happens when the coach deleted it. An extension
  touches no enrollment that already stands. Two products that cover one plan: the enrollment
  points at the subscription that ends later. A coach's own pause or a removed enrollment: say what a payment
  does to each, with a recommendation.
- **R9 — what cannot be delivered does not lose the money.** The product, a plan or its creator is
  gone meanwhile: the payment is recorded and the period granted, what can be delivered is, and the
  rest reaches us as an error with ids and no personal data.
- **R10 — a purchase that is applied stops being in the way** of the next one, and one that was
  refunded too. Bring the stages.
- **R11 — FREE.** The same request as any purchase; the answer has no page. Once per account and
  product for good. It never replaces a row that is paid or granted. The same side effects.
- **R12 — configuration.** `BILLING_ENCRYPTION_KEY` joins the check before a purchase, so nobody
  pays with nowhere to keep his card. Without the variables the platform builds, boots and serves
  the rest; the webhook route answers without writing. No default value, no CI file edited.
- **R13 — the route.** Node runtime, `maxDuration` that covers the slowest path (SB-43), a limit on
  how many forged requests reach monobank's key, nothing of a body or a card in the logs or in Sentry, held by a
  test. The start of a purchase gets its `maxDuration` too; its own deadline (SB-143) only if it is small.
- **R14 — one lock order.** Applying runs under the athlete's lock of the purchase; no lock is held
  over a network call. Two athletes who buy the same plan at once both get in.
- **R15 — a migration is allowed**, additive only, no change to existing rows. Production gets it on
  the owner's separate word.
- **R16 — documents that become false** change with the code: the two READMEs,
  `docs/BOUNDED-CONTEXTS.md`, `docs/DEPLOY.md`, `packages/env/README.md`, `.env.example`, the local
  stack's runbook where the tunnel and the variables stand (SB-144 counts six).

## Scope fence

- **Touch:** `packages/api-server/src/endpoints/billing/**`, `src/mappers/billing/**`,
  `src/infrastructure/payment/**`, `src/test/**`; the LMS and coaching endpoints only as far as an
  existing function has to run inside the billing transaction, with its behaviour unchanged;
  `prisma/schema.prisma`, one new migration, `prisma/seed/clear-all.ts`;
  `packages/contracts/src/entities/billing/**` and its exports; `packages/errors/**` and the client's mapping if a
  code is new; `packages/env/**`; `packages/shared/src/{sentry,logger}*`; `packages/api-routes/**`
  only if a signed public route has no factory; `.dependency-cruiser.cjs`;
  `apps/platform/src/app/api/billing/**` (new), `apps/platform/src/app/api/platform/athlete/purchases/**`;
  the documents of R16. A direct consumer of a granted change may change with it and is reported.
- **Do NOT touch:** `endpoints/{cms,iam,mobile-compat}/**`; `apps/platform/src/app/api/v1/**`;
  `apps/{admin,marketing,storybook}/**`; existing migrations; `.github/**`; lockfiles and
  `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`.

## Sacred

The iOS wire contract and its golden tests · production data · the Billing-blindness of LMS and
Coaching (D-7): Billing calls them, never the other way round · the dep-cruiser context rules.

## Acceptance (each is a criterion with its edges)

- The same webhook twice, three times and in parallel: one transaction, one period, one enrollment.
- Every order of `created`, `processing`, `success`, `reversed`, with repeats, ends in one state.
- A forged, a foreign and a mismatched message (amount, currency, reference, invoice) grants nothing.
- Every row of R5 and R7, with the instants of the boundaries, on both sides of a daylight-saving change.
- `COPY` re-anchors the weeks to the boarding Monday; the source plan is unchanged; the repeat
  returns the earlier copy.
- A failure in the middle leaves nothing half done, and the next delivery finishes the work.
- A parallel cancel, start and webhook of one athlete, and two athletes on one plan.
- No card token in the ledger, a log, an error, Sentry or an answer.
- `FREE` once; a start by an athlete whose paid invoice no webhook told about.
- Without the variables: build, boot, the list, the cancel.
- The adversarial pass of `docs/planner-discipline.md` (d).
- At the final HEAD: vitest of every project the diff reaches, the api-server suite, `pnpm
check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform build, the
  migration on an empty database and on one with rows, no drift.

## Environment and standing constraints

- A cloud container: no Docker, no `task`. `export PATH=/opt/node24/bin:$PATH` first in every
  shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_shadow`, user and password
  `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test
pnpm --filter @repo/api-server test`, one run at a time on one database; while iterating only the
  affected files. Four cores: `--maxWorkers=2`, no build beside a test run. Leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's API; its public
  docs may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- No comments in code; delete those in regions you edit. No signatures of any tool.
  Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify`.
- Artifacts carry no code: paths, names, signatures and criteria in prose.

## Plan-gate report

Each with a recommendation, never an option list: the webhook's path from bytes to answer with every
failure; the stages and the migration in prose; the machine's table with every date; the refund's
arithmetic; the period function; how the earlier copy is found; the LMS functions that have to run
in our transaction and how; the interleavings of R14; the answer of a `FREE` purchase and who reads
the old shape; what stays for 1.3; what the owner has to know; anything here the tree contradicts.
