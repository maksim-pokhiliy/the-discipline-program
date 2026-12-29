/ai-shared:feature The emails of a subscription and the athlete's own payment in the grace (storefront-billing 1.3b): every event of a subscription reaches the athlete once by email, and an athlete whose charge failed can try the stored card again or pay with a new one.

# Step 1.3b — emails, "try again", "pay with a new card"

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

1. **Emails.** An athlete learns of what happens to his paid subscription, in English, one email for one event.
2. **"Try again with this card".** In the grace he repeats the charge himself, and confirms it at his bank when the bank asks (3-D Secure).
3. **"Pay with a new card".** In the grace he pays the period he owes on his own terms, not on those of the price row.
4. **The notice of a closed program**, three days before the period ends.

Not yours: any screen or button (2.3); the wall's button (SB-139); a raised price for present subscribers and SB-164 (3.1); the monitor of the run (SB-161); the iOS shim (1.4); the release.

## Read before planning

- `initiatives/storefront-billing/`: `step-1.3b-brief.md`, `step-1.3b-gate.md`; `decisions.md` D-3, D-7, D-11, D-20, D-25 to **D-31**; `domain-model.md` §4 and §7; `deferred.md` SB-4, SB-38, SB-113, SB-146, SB-148, SB-164 to SB-169; `monobank-notes.md`, "3DS" and "0.2 spike".
- `packages/api-server/src/endpoints/billing/**` and its README; `src/infrastructure/payment/**` with its README, above all "3-D Secure on a charge" and "Outcomes that stay unknown"; `src/infrastructure/email/**` with its README; `packages/email/**`; the three senders there are (invitation, password reset, lead).
- `src/services/retention`, `prisma/seed/clear-all.ts`, `docs/DEPLOY.md`, `docs/planner-discipline.md`, `docs/runbooks/local-stack.md` from "Trying a renewal and a decline by hand".

## Rulings (the owner's are D-26 and D-29 to D-31; the rest are the planner's, 2026-12-29)

### Emails

- **R1 — the events.** Only for a `MONOBANK` subscription; a `FREE` and a `MANUAL` one bring none, and neither does a deleted athlete.

  | Event          | When                                                                   | What it says                                                                                    |
  | -------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
  | active         | a purchase was applied and gave a period, whatever its kind            | the product, the amount, the end of the period; the date of the next charge when the row renews |
  | renewed        | a renewal was applied, by the run or by the athlete's own repeat       | the amount, the new end, the date of the next charge                                            |
  | charge failed  | the grace opened, a missing card and an unanswered 3-D Secure included | the product, the hour the access closes, that we try once more and when, the two ways to pay    |
  | last day       | the automatic repeat was declined                                      | the hour the access closes; only what he can still do                                           |
  | closed         | the grace ended without a payment                                      | that access is closed and how to come back                                                      |
  | canceled       | he cancelled, the first time for this period                           | until when the access lasts, or that it ended when he cancelled in the grace; no further charge |
  | ends soon      | a period that does not renew, never cancelled, ends within three days  | the end, how to pay for the next one. Not for a period of three days or less                    |
  | program closed | the notice of R9                                                       | no further charge, the end of the access                                                        |

  A payment on a cancelled row says nothing of a next charge. A payment that gave no day (its period is over, or it was first seen refunded) brings no "active". A full refund brings no email: name it at the gate as left out. Nobody gets "closed" after "program closed" or "canceled". A one-off period that ran out and a cancelled one bring no "closed": they were told before.

- **R2 — once.** The fact that an email is owed is written in the same transaction as the event it tells of, under a unique key of the event, so that a run cut off, two runs at once, a repeated message and a repeated request can neither lose it nor make a second one. Name the key of every event, and show for each that the same event cannot come under two keys nor two events under one. Expect one additive migration.
- **R3 — sending** happens after the commit, never inside a transaction or under a lock, and never fails, delays or repeats what it tells of: not a webhook's answer, not a purchase, not a charge. What was not sent is sent by the next run. A crash between the sending and its record must not send twice: Resend keeps an `Idempotency-Key` for 24 hours and answers 409 to another payload under the same key (<https://resend.com/docs/dashboard/emails/idempotency-keys>), so what an email says is fixed with the event and not read anew. The installed SDK passes the key; verify how.
- **R4 — an email that is no longer true is not sent.** "Last day" after he paid, "ends soon" after he extended, "charge failed" a day later. Give every event a rule for when it lapses, and a bound after which nothing is tried again and a person hears of it once.
- **R5 — bounds and faults.** The emails of a run have a budget of their own in number and time and never take that of the charges. One address that always fails does not hold up the others. Without the email variables everything else works, and one error a run says so while something is owed. The existing sender swallows a failure and answers nothing; the emails here need to know. Extend it without changing what the three present callers see.
- **R6 — no card, no address, no name** in a log, an error or the new table beyond what the record needs: prefer ids and the facts of the event. Say what happens to the rows with time (retention) and when a user or a subscription is deleted in the tests' cleanup and `clear-all`.
- **R7 — the texts** are the planner's to approve and the owner's to veto: bring every subject and body in the plan as plain strings. Short, plain English, no marketing. Amounts as `1,200 UAH`; dates and hours in `Europe/Kyiv`, with the zone named beside an hour. Links lead to the athlete's profile, the return address of a payment today: no link pays, cancels or signs in by itself, because mail scanners open links.

### The athlete's own repeat

- **R8 — `POST` under `subscriptions/[subscriptionId]/`**, with the conventions of its neighbours (`Idempotency-Key`, the auth and rate-limit wrappers, a contract, `maxDuration` where Monobank is called). It answers: paid; declined; to be confirmed, with the address of the bank's page; still in progress.
  1. Who may: his own `MONOBANK` row in the grace, that renews itself, holds a card and is not closed for good. Every refusal has a reason the screen of 2.3 can tell apart; reuse the error codes there are before adding one.
  2. It is a payment the customer starts: `initiationKind: "client"` with a `redirectUrl` (D-3). The automatic charge stays `merchant`. Read Monobank's public documentation of `wallet/payment` and of removing an invoice; what it does not say is a point for the gate, not an assumption.
  3. D-31.1: it moves neither `nextChargeAt` nor `graceEndsAt`, and a payment leaves no automatic repeat behind.
  4. D-31.2: five attempts in a grace, one constant; the next only when the last has an answer. An attempt that failed on our side or never reached the bank does not count. A charge of the run does not count.
  5. Never twice: against the run, a second tab, an open "new card" page, a cancel, a message, the end of the grace. One of them is at the bank at a time, by the record and the lock there are. An open page of a new card is settled before the repeat, as a start settles pages.
  6. A confirmation page that is left open holds the end of the access and the automatic repeat for an hour at most. After it the attempt is over. A payment made on that page later, or whose message was lost, is still found and applied (SB-166), also for the page of an automatic charge closed as `CHALLENGE`: say for how long it is asked about and what that costs a run.
  7. His declined attempt writes no email and opens no new grace.
- **R9 — the notice of a closed program** (D-31.5). The run looks at renewing rows whose period ends within three days and applies the rule of D-29.4 and 5, the coach's removal of an athlete included. In one transaction the renewal goes off, the card leaves the row and the email is owed. What the charge itself finds closed, later than that or in the grace, brings the same email. A period shorter than three days is looked at on its last day. A row with a payment in progress is left for the next run.

### The new card

- **R10 — his own terms.** A priced start for a product whose row is in the grace takes the terms of the latest paid auto-renewing purchase (`findSoldTerms`), in either form, whatever the price row says; a product off sale, an inactive price and a price that no longer offers auto-renewal do not refuse it; a product closed for good does. One function decides the terms, so that 3.1 adds the move date there. The answer of `GET subscriptions` shows the amount he would be charged. After the grace an ordinary purchase at today's price, as now.
- **R11 — what 2.3 needs** from `GET subscriptions`, and nothing more: whether "try again" can be offered, how many attempts are left, and the amounts of R10. SB-146 has the rest and stays with 2.3.

### All

- **R12 — a migration is allowed**, one, additive only: the code that is live must keep working on it.
- **R13 — a way to try it by hand** (the owner walks the checklist): the local Monobank learns the `client` charge with its page; the emails can be read on a developer's machine without a real key and without leaving it. The SDK reads `RESEND_BASE_URL`; propose the smallest honest way, without a switch in the product's code.
- **R14 — what the log says:** the style of the README's tables; every new error has its line on what a person does.
- **R15 — documents that become false** change with the code: the READMEs of billing, payment, `infrastructure/email` and `packages/email`, `docs/DEPLOY.md`, `docs/BOUNDED-CONTEXTS.md`, `docs/runbooks/local-stack.md`, `.env.example`.

## Scope fence

- **Touch:** `packages/api-server/src/endpoints/billing/**`, `src/mappers/billing/**`, `src/infrastructure/{payment,email}/**`, `src/test/**`; `packages/email/**`; `prisma/schema.prisma`, one new migration, `prisma/seed/clear-all.ts`, `src/services/retention/**` only if R6 needs it; `packages/contracts/src/entities/billing/**`; `packages/errors/**` if a code is new; `packages/env/**` only for a new variable; `.dependency-cruiser.cjs`; `apps/platform/src/app/api/{cron,billing}/**`, `apps/platform/src/app/api/platform/athlete/{purchases,subscriptions}/**`; the documents of R15. A direct consumer of a granted change (an importing test, a census of tables) may change with it and is reported.
- **Do NOT touch:** `endpoints/{cms,iam,lms,coaching,mobile-compat}/**`; `apps/platform/src/app/api/v1/**`; `apps/{admin,marketing,storybook}/**`; existing migrations; `.github/**`; lockfiles and `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`.

## Sacred

The iOS wire contract and its golden tests · production data · the Billing-blindness of LMS and Coaching (D-7) · the dep-cruiser context rules · the emails that exist: their text and behaviour do not change.

## Acceptance (each is a criterion with its edges)

- Every event of R1 brings exactly one email with the right facts, and every "none" of R1 brings none; each at both sides of a daylight-saving change where it names an hour.
- One event told twice: two runs at once, a run cut off between any two writes, a repeated message, a repeated request, a payment met by two doors. One email.
- A sender that is down, slow, refuses one address, refuses the key, or is not configured: the money and the access are as without emails; the email goes out later once, or lapses by its rule.
- An own repeat: paid; declined; confirmed on the page; page left open; page paid after the hour with and without its message; the sixth attempt; a second one while the first is open; before, during and after the automatic repeat; in the last minute of the grace; against a cancel, a new-card page and a refund in parallel. Never two payments for one period; the automatic repeat at its hour unless he paid.
- An outage, a wrong token and missing variables during his attempt: a clear answer, no attempt counted, no grace opened or ended by it.
- A new card in the grace after a raise, after a lowered price, off sale, with an inactive price, closed for good; one-off form; the page paid after the grace; the renewal after it charges the same old terms.
- A program archived eleven days, three days and one hour before the end; brought back before and after the notice; one of two programs closed; an athlete removed by the coach; a personal copy whose template is archived gets no notice.
- What 1.3a promised still holds: its suite is green, and a test whose expectation changes is named with the ruling that changes it.
- No card token, address or name in a log, an error, Sentry or an answer.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform build, the migration on an empty database and on one with rows, no drift.

## Environment and standing constraints

- A cloud container: no Docker daemon, no `task`. `export PATH=/opt/node24/bin:/opt/node22/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_c_test`, `tdp_shadow`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; the whole of it goes in two shards on two databases (`--shard=1/2`, `--shard=2/2`). While iterating only the affected files. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's or Resend's API; their public docs may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- No lock file and no CI file changes; no new dependency without a ruling.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: the table of R1 with the key, the writer, the lapse of every email and its text; the record and the migration in prose; the path of one own attempt with every failure, and the table of its interleavings (R8.5); what Monobank's documentation answers on R8.2 and R8.6; what the hour of R8.6 does to the end of the grace; the order and the budgets of the run with the arithmetic for 500 subscribers; how the owner reads an email and confirms a page by hand (R13); what he has to know; anything here the tree contradicts.
