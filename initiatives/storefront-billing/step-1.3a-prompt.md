/ai-shared:feature Renewals, grace and reconciliation (storefront-billing 1.3a): the platform charges a stored card when a period ends, ends what is not paid, and finds the payments and refunds that no message told of.

# Step 1.3a — renewals, grace, reconciliation

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

A subscription lives and ends without a person in between.

1. **The renewal.** An hourly scheduled run charges the stored card of every auto-renewing subscription whose period has ended. Success opens the next period; a decline opens the grace of 48 hours.
2. **One repeat**, 24 hours after the decline, inside the grace.
3. **The end.** An expired grace, a one-off period, a `MANUAL` or a `FREE` grant and a cancelled period become `EXPIRED` in the database, not only in the reading of it.
4. **Reconciliation.** Payments, refunds and charges whose message was lost are found from monobank's status and applied; what stands unfinished is finished.
5. **Never twice.** A charge and a payment by hand cannot both pay for one period.

Not yours: emails, the athlete's "try again" and "pay with a new card" endpoints (1.3b, next; leave them a clean function to call, build no mechanism for them); any screen (2.3); admin and coach side, price editing (3.1, 3.2); the iOS shim (1.4).

## Read before planning

- `initiatives/storefront-billing/`: `domain-model.md` §4 and §7; `decisions.md` D-3, D-7, D-11, D-20, D-25 to **D-29**; `deferred.md` SB-1, SB-16, SB-26, SB-38, SB-113, SB-142, SB-145, SB-148, SB-151, SB-152, SB-153; `monobank-notes.md`.
- `packages/api-server/src/endpoints/billing/**` and its README, above all "What applying a payment leaves to 1.3" and "What the purchase endpoints leave to 1.3": each point there is closed here or named at the gate. `src/infrastructure/payment/**` and its README, above all "3-D Secure on a charge" and "Outcomes that stay unknown".
- The one scheduled job there is: `apps/admin/vercel.json`, `apps/admin/src/app/api/cron/retention/route.ts`, `src/retention`; the platform's `proxy` and public routes; `docs/DEPLOY.md`, `docs/planner-discipline.md` (d).

## Rulings (the owner's are D-29; the rest are the planner's, 2026-12-28)

- **R1 — the run.** A route of the **platform** app, `GET /api/cron/billing`, guarded by `CRON_SECRET` the way the retention route is, once an hour in the platform's `vercel.json`. Two runs at once, a missed run and a repeated one do no harm. A run is bounded in time and in work; what does not fit waits for the next one, and one subscription that always fails never hides the others (the lesson of 1.2). Without the merchant token or the encryption key the run still ends what is due and says that it charged nothing. With a card of nobody due it makes no call.
- **R2 — the charge has a record of its own**, written under the athlete's lock before monobank is called. It stands in the way of a purchase start, and an open purchase stands in the way of a charge until it is settled (SB-145). No lock and no transaction stays open over a call. Prefer the `Purchase` record and its reference to a second table, unless the design shows why not; the webhook has to find a charge by its reference as it finds a purchase.
- **R3 — a charge whose outcome is unknown is never repeated.** A timeout, a 5xx, a server that died after the call: the next step is a question to monobank, not a second charge. Find in monobank's public docs what answers it when we hold no invoice id (the statement by period and our reference is the candidate); say what happens to the access meanwhile, and what happens when no answer ever comes. It reaches a person as an error, and the athlete does not lose access for it.
- **R4 — what counts as a decline.** A 200 with `failure`, and `processing` with a challenge address (D-3). `processing` without one is unknown until a later read. The decline of a real card is unverified (SB-1): read the docs, map narrowly, and keep every 4xx that is not a documented refusal of the card out of "declined". An error of our own configuration (401, 403) must not send every subscriber into the grace. Bring the table to the gate.
- **R5 — the terms** are those of the subscription's latest paid purchase or renewal, never the price row, which the admin still edits in place (D-29.2).
- **R6 — who is not charged:** a deleted athlete (his rows also lose the card and the auto-renewal), a product or a program closed for good (D-29.4 and 5: the renewal goes off, the period ends at its end, no grace), a row without a card. For the last: the card is read again from monobank first (SB-153); when there is none the row goes the way of a decline, without a call. A product off sale IS charged.
- **R7 — the dates.** A renewal continues from the old end (D-28, `applyPayment`). One exception, for every payment made in the grace: a period that would be over when it is paid starts at the payment instead. State what a run after a long outage of ours does: nobody is charged for days that have passed without his knowledge; bring a bound with a recommendation.
- **R8 — the grace** counts from the first decline. The repeat does not prolong it. A decline of the repeat, a repeat with an unknown outcome and a payment by hand each have a stated end.
- **R9 — a cancel wins.** A cancel before the charge is recorded: no charge. During the call: the payment gives its period, the row stays cancelled, no card is kept (D-28.1). A cancel made on an already cancelled row, after a payment that is not applied yet, is not lost (SB-153).
- **R10 — two covers.** Before a row closes, by a cancel or by its end, an enrollment that another open subscription covers moves to that one (SB-151).
- **R11 — reconciliation** works from what is in the database: unfinished events, `PAID` and undelivered purchases, `OPEN` ones past their hour, charges without an outcome, and the paid invoices of periods that still run, for refunds (SB-152). How often each is asked is bounded; bring the arithmetic for 500 subscribers against the time of a run. An invoice monobank no longer reads stops blocking its programs by a stated rule, and a person hears of it (SB-142).
- **R12 — the card at the end.** When a row ends for good, its card leaves the row. `DELETE wallet/card` at monobank stays unproven (SB-38) and one card may stand behind several rows: say at the gate whether to call it, with a recommendation.
- **R13 — the access** of an auto-renewing row stays open between the end of its period and the outcome of its charge, however late the run. Say how long at most when nothing runs at all.
- **R14 — a migration is allowed**, additive only.
- **R15 — what the log says:** ids and our own codes; a count per kind at the end of a run. No card, no amount beside a person's data.
- **R16 — a way to try it by hand.** The run is one HTTP call. Keep a decline reproducible on a developer's machine without a switch in the product's code: the tests' fake port is not that; propose the smallest honest way (a local stub in place of monobank's address is the candidate).
- **R17 — documents that become false** change with the code: the two READMEs, `docs/BOUNDED-CONTEXTS.md`, `docs/DEPLOY.md` (`CRON_SECRET` on the platform project), `packages/env/README.md`, `.env.example`, `docs/runbooks/local-stack.md`.

## Scope fence

- **Touch:** `packages/api-server/src/endpoints/billing/**`, `src/mappers/billing/**`, `src/infrastructure/payment/**`, `src/test/**`; the LMS and coaching functions Billing already calls, behaviour unchanged for their other callers; `prisma/schema.prisma`, one new migration, `prisma/seed/clear-all.ts`; `packages/contracts/src/entities/billing/**`; `packages/errors/**` if a code is new; `packages/env/**`; `packages/shared/src/{sentry,logger}*`; `turbo.json` only for an environment variable's name; `.dependency-cruiser.cjs`; `apps/platform/vercel.json`, `apps/platform/src/app/api/cron/**` (new), `apps/platform/src/app/api/billing/**`, `apps/platform/src/app/api/platform/athlete/{purchases,subscriptions}/**`, the platform's `proxy` only if it stops the route; the documents of R17. A direct consumer of a granted change may change with it and is reported.
- **Do NOT touch:** `endpoints/{cms,iam,mobile-compat}/**`; `apps/platform/src/app/api/v1/**`; `apps/{admin,marketing,storybook}/**`; `packages/email/**`; existing migrations; `.github/**`; lockfiles and `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`.

## Sacred

The iOS wire contract and its golden tests · production data · the Billing-blindness of LMS and Coaching (D-7) · the dep-cruiser context rules.

## Acceptance (each is a criterion with its edges)

- A due row is charged once: two runs at once, a run repeated, a run after a crash at every point between the record and the applied payment.
- Success, decline, decline then success of the repeat, decline twice then `EXPIRED`, each with every date, on both sides of a daylight-saving change.
- Unknown outcome: no second charge, access kept, the late answer applied whichever door brings it.
- A charge against a start, a cancel, a webhook and a refund of the same athlete, in parallel.
- An athlete with an open "pay now" page in the grace pays once.
- Each case of R6; a price edited after the sale; a product off sale; a product of two programs with one archived; a personal copy whose template is archived is charged.
- Two subscriptions over one plan: neither a cancel nor an end closes a paid program.
- A lost payment, a lost refund, an expired page and an unreadable invoice are found by the run.
- A one-day tariff with auto-renewal renews every day (SB-113) and a decline of it buys no period that is over.
- An outage of monobank, a wrong token, missing variables: nobody enters the grace for it.
- No card token in a log, an error, Sentry or an answer; the route refuses without the secret and when none is set.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform build, the migration on an empty database and on one with rows, no drift.

## Environment and standing constraints

- A cloud container: no Docker, no `task`. `export PATH=/opt/node24/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_c_test`, `tdp_shadow`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; while iterating only the affected files. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's API; its public docs may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- No lock file and no CI file changes; no new dependency without a ruling.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: the path of one row through a run with every failure; the record of a charge, its stages and the migration in prose; the table of R4; what answers R3; the dates of R7 and R8 in a table; the interleavings of R2 and R9; the arithmetic of R11; the bound of R13; what 1.3b will call; what the owner has to know; anything here the tree contradicts.
