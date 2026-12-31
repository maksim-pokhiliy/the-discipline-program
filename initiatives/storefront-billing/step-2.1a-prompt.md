/ai-shared:feature Buying a program without an account, the server side (storefront-billing 2.1a): a stranger pays for a program with nothing but a name and an email, the account appears only after the money arrived, one letter confirms the payment and brings the link for the password, and an address that already has an account goes through the ordinary sign-in straight to monobank's page.

# Step 2.1a — a purchase without an account, on the server

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

1. **The start.** The dialog of the marketing site (built in 2.2) sends a price, the way to pay, a name, an email and a language. The platform answers with monobank's page, or says that the email has an account and where to sign in.
2. **The payment.** Money that monobank confirms makes the account, the purchase, the open program and one letter: the payment is received, set your password.
3. **The account holder.** From the dialog he signs in on the platform's ordinary page and lands on monobank's page at once. The platform gets no payment screen and no confirmation screen.
4. **The page after the payment** (built in 2.2 on the site). The platform answers its questions by a secret link: what became of the payment; the address was wrong, here is the right one; send the letter again.
5. **The dead link.** Whoever opens the letter after 72 hours is offered a new letter in place of "contact your coach".
6. **What nobody paid for** is deleted after 30 days.

Not yours: the dialog and the page of the site (2.2); Ukrainian words on the platform and in the letters (2.1b); the contact form and the change of an email in the admin (2.1c, SB-181, SB-182); the pay button of the wall and the subscription card (2.3); free programs for a stranger (SB-180) and bundles that are partly paid (SB-179), both 3.1; SB-164; the release and its variables.

## Read before planning

- `initiatives/storefront-billing/`: `step-2.1-gate.md` with the table of cases the owner agreed to; `decisions.md` **D-33**, D-20, D-25 to D-31; `domain-model.md` §3 to §5 and §8; `design-2.2-purchase.md` (what the two screens will ask for); `deferred.md` SB-39, SB-136, SB-139, SB-143, SB-164, SB-179 to SB-182; `step-1.3b-hand-check.md` for how a payment is tried by hand. `docs/BOUNDED-CONTEXTS.md`, `docs/DEPLOY.md` ("Turning payments on", "The hourly run"), `docs/planner-discipline.md`.
- `packages/api-server/src/endpoints/billing/**` with its README and tests; `src/infrastructure/payment/**`; `src/endpoints/iam/{user-creation,invite-token,send-invitation-email,password-reset,auth-service}*`; `src/endpoints/coaching/coach-invite/**`; `src/services/retention/**`; `src/test/**` (the stubs of the bank and of the mail service, the stands, the fixtures); `prisma/schema.prisma` and the last four migrations.
- `packages/contracts/src/entities/billing/**`, `entities/iam/**`, the locale contracts; `packages/errors`; `packages/email/src/templates/**`; `packages/env/src/**`; `packages/api-routes/src/**` (route wrappers, rate limits, error answers).
- `apps/platform/src/app/api/{billing,cron,auth}/**`, `api/platform/athlete/{purchases,subscriptions}/**`; `src/lib/server/**`; `src/proxy.ts`; `src/app/(auth)/**`; `src/modules/invite/**`; `packages/auth/src/utils/validate-callback-url.ts`; how `apps/marketing` calls anything over HTTP today.
- `.dependency-cruiser.cjs`, every rule that names `billing`, `iam`, `marketing` or `platform`.

## Rulings (the owner's are D-20, D-26 to D-33 and the table of cases; the rest are the planner's, 2026-12-31)

- **R1 — an order is a record of its own.** Until the money is confirmed there is an order: the price and its terms as they were at the start, the way to pay, the name, the email, the language, monobank's invoice. No `User` and no `Purchase` exists for it. At the confirmed payment the order becomes a `Purchase` of a real user under the same id, so that monobank's reference, the ledger of messages, the check of a mismatched invoice, refunds, delivery, letters and reconciliation go on working on `Purchase` as they do, and `Purchase.userId` stays mandatory. Verify that this holds in the tree: name every reader that can meet an order before it is a purchase. If it does not hold, say what breaks and what you propose instead.
- **R2 — who the email belongs to, at the start.** The address is normalised as the sign-in does it.
  1. No account: an order and monobank's page.
  2. A live athlete without a password: the same. One exception: the program cannot be sold to him now (his subscription renews by itself, a payment of his is being confirmed). Then no page is opened, his letter with the link goes out again, and the answer says only that the address has an account that waits for its password and that the letter is on its way.
  3. An account with a password, whatever its role: the answer says that the email has an account and gives the address of R6. No secret of R7 is in that answer.
  4. A soft-deleted account, or one without a password whose role is not an athlete's: the answer is "write to us", without a reason.
- **R3 — what a stranger can do.** The start is public and has limits by caller and by email. It never tells what an account has bought. Every start makes an order, a page and a secret of its own; nobody is ever handed the page or the secret of an order he did not start, the repeat of the same email and terms included. The price must be for sale to anybody; a free price is refused. The answers a stranger can get are a closed list, and 2.2 can tell the states of the brief apart by them.
- **R4 — whoever paid gets the period (D-28).** What the start decided is decided again at the payment, in one place, under a lock that two payments for one address share.
  1. No account by then: an athlete is created with the name of the order, as a coach's invitation creates one. An account without a password: the payment lands on it. An account that has a password by then: it lands there too, and the letter is today's.
  2. The account already has the program: the payment extends it. Say what every state of a subscription and both ways to pay give, the case of two orders of one email paid in the same second included.
  3. The account is soft-deleted or no athlete by then: the money is on record and reported, as a deleted athlete's is today.
  4. Only money that has arrived creates anything: a hold, a payment in progress, a declined card and an expired page create no account. Say what a full refund does that is heard of before the payment was.
  5. The same payment told twice, by a message, by the hourly run and by the page of R7 at once: one account, one purchase, one letter.
- **R5 — the saved card.** The wallet of the invoice cannot be the user's id, for there is no user; it is an id that exists at the start. The stored token is bound to the user as D-20 says, at the moment the user is known. Measure in the code what reads the wallet's id.
- **R6 — the account holder's way.** One address on the platform under the athlete's home, with the order's id in its path, so that the ordinary sign-in brings him back to it by itself. Signed in as an athlete he is sent to monobank's page by the purchase start that exists, with all its rules; he pays for the account he signed in to, whatever email he had typed. Opened again before he pays it leads to the same page, never to a second one. A refusal sends him to the site's dialog with a code, and for a program he already has with what the dialog says: until when, or that it renews by itself. The address draws no screen. A coach or an admin buys nothing there. Say what a prefetch, a double click and a slow bank (SB-143) do.
- **R7 — the secret link.** Every monobank page this step opens returns to one address on the site, made of `NEXT_PUBLIC_MARKETING_URL`, a path that is one constant, and a secret of that order. The secret is random, is kept as a hash, and is made for the one who pays: for an account holder at R6, not at the start. By it the platform answers:
  1. what became of the payment: being checked, received, did not go through; unknown, malformed and deleted secrets read the same;
  2. for a received one the program, the amount, the end of the period, the next charge or none, the language, whether the account has its password, and the address in full only while it has none;
  3. for one that did not go through what the dialog needs to be filled in again.
     A buyer who comes back before monobank's message must not wait for the hourly run: the answer may ask the bank, within a limit, and what it hears is settled by the one path of R4. Once the password is set the answer carries no name and no email. The purchases an athlete starts through the API that exists keep today's return address.
- **R8 — a wrong address.** It can be fixed by the secret of the order that created the account, while the account has no password and holds nothing but that order: no second payment, no invitation of a coach or an admin. The new address must belong to no account, a soft-deleted one included; otherwise nothing changes and the answer is "write to us". The account and the order change together, every link sent to the old address is dead, the letter goes to the new one. There is a limit per order.
- **R9 — one letter.** An athlete without a password gets one letter for a purchase: what today's "Payment received" says, and the link to set the password with its 72 hours. No invitation beside it. It goes through the records of owed letters, so that a failed sending is repeated and nothing is sent twice. A link that no administrator issued needs no invented one. "Send again" sends that letter with a fresh link, and the old link dies. Three letters in 24 hours, as a coach's invitations. The words are English, in the voice of the eight that exist; 2.1b translates them.
- **R10 — after 72 hours.** The set-password page, opened by a dead link of an account that still has no password and has paid, offers a new letter by one button. The letter goes to the account's address, which the page neither asks for nor shows, within the limit of R9. A coach's invitation keeps today's words. The page uses the components and the look it has.
- **R11 — 30 days.** An order nobody paid is deleted 30 days after its start, by a job that already runs. An order with money behind it, or whose payment is still unknown, is never deleted by it. An order that became a purchase keeps what R7 needs.
- **R12 — nothing is lost.** The hourly run finds an order that was paid and whose message never came, and one whose invoice was made while its answer was lost, as it does for purchases, and never opens or charges anything for an order.
- **R13 — how the site gets here.** The buyer's browser calls the platform across origins; only the site's origin is allowed, only on these routes, without cookies. No billing code, merchant token or import of api-server enters `apps/marketing`, and no boundary rule is loosened. The platform's own pages and its other routes answer other origins as today.
- **R14 — the language** of the purchase is kept on the order, by the locale contracts that exist, and comes back in the answer of R7. Nothing else reads it in this step. The owner told us that the platform's languages and words will one day be managed in the admin like the site's: hard-code no list of two languages.
- **R15 — one migration**, additive, safe while the code of today still runs on it.
- **R16 — money rules stay.** Nothing changes for an athlete who buys, renews, cancels or is refunded today: the endpoints, the texts of the eight letters, the state machine, the order in which a payment is applied.
- **R17 — a way to try it by hand** (the owner walks the checklist): with the local bank and the local mailbox of the 1.3b check, and once in monobank's test mode. There is no dialog and no page yet, so a purchase starts with a command and the site answers 404 after it. Say what the stubs and the scripts lack.
- **R18 — documents that become false** change with the code: `docs/BOUNDED-CONTEXTS.md`, the README of billing, `docs/DEPLOY.md`, `.env.example` where a variable gains a reader, the runbooks.

## Scope fence

- **Touch:** `packages/api-server/prisma/schema.prisma` and one new migration; `packages/api-server/src/endpoints/{billing,iam}/**`, `src/mappers/{billing,iam}/**`, `src/services/retention/**`, `src/infrastructure/payment/**` only where R5 or R7 needs it, `src/test/**`; `packages/contracts/src/entities/{billing,iam}/**`; `packages/errors/**`; `packages/email/**`; `packages/api-routes/src/**` for the wrapper of a public route; `apps/platform/src/app/**` for the new routes and the invite pages, `src/modules/invite/**`, `src/lib/server/**`, `src/proxy.ts` if R6 needs it, `src/test/**`; the documents of R18. A direct consumer of a granted change (an importing test, a fixture of a changed type, a generated section) may change with it and is reported.
- **Do NOT touch:** `apps/{admin,marketing,storybook}/**` (the admin's cron route only if R11 lands there and needs it); `packages/api-routes/src/legacy-shim/**`; `endpoints/{cms,lms,mobile-compat}/**`; `endpoints/coaching/**` except a fixture; the old migrations; `.dependency-cruiser.cjs`; `.github/**`; lockfiles and `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`; the iOS repository.

## Sacred

Money: no charge, no page and no period twice, none lost · production data · an account is never taken over by whoever knows its email, an order's id or an old link · nobody without a sign-in learns what an account bought · the card token's ciphertext and its binding (D-20) · the iOS wire contract · the dep-cruiser context rules · what an athlete with an account sees and pays today.

## Acceptance (each is a criterion with its edges)

- Every row of R2 answers as it says, for every role, with and without a password, soft-deleted, and for an address in other letter case or with spaces; the answer of a start carries nothing of the account.
- Until the payment is confirmed no `User` and no `Purchase` exists; after it there is one of each, the program is open, the coach is assigned as for any purchase, and one letter is owed.
- Every way the same money can be told (R4.5), in any order and at the same time, leaves one account, one purchase, one period and one letter.
- Two orders of one email, both paid: one account, both payments on record, the time of both periods.
- Every change between the start and the payment: an account appears, gets a password, is deleted, is invited by a coach; the price goes off sale or changes; the plan is archived. The money keeps its promise as it does for purchases today.
- A declined card, a page nobody paid, a hold, an amount that does not match: no account, and the answer of R7 says so.
- A refund, full and partial, of a purchase that began as an order does what it does today.
- An auto-renewing purchase that began as an order renews by the hourly run with the saved card.
- The account holder: signed out, signed in, signed in as a coach, twice in a row, with every refusal of the purchase start; each ends where R6 says, and there are never two payable pages for one purchase.
- The secret: a wrong, an old, a malformed one, one of another order; before and after the password is set. A secret never opens another buyer's data, and no answer or log carries a secret, a card token or an email that R7 does not name.
- The address is fixed only in the case of R8; every other case is refused and changes nothing; a race of a fix with a password being set, with a second payment and with another fix has one winner; the old links are dead.
- The letter: one per purchase for a newcomer, today's for everybody else; a failed sending is repeated; the limit of R9 holds over all the ways to ask for a letter.
- The dead link: expired, replaced, used, unknown; an account with and without a password, with and without a purchase; a coach's invitation reads as today.
- 30 days from both sides of the moment, and every stage of an order; an order with money is never deleted.
- A lost message and a lost answer of the bank are found by the hourly run; a run that finds nothing asks the bank nothing it does not ask today.
- Cross-origin: the site's origin, another origin, no origin, a preflight; the other routes as today.
- Everything an athlete can do with purchases today answers as before; the suites that exist stay green.
- The migration applies to a database of today's schema with rows in it, and the Prisma client of today's code reads and writes that database.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform build.

## Environment and standing constraints

- A cloud container: no Docker daemon, no `task`. `export PATH=/opt/node24/bin:/opt/node22/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_shadow`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; the whole of it goes in two shards on two databases (`--shard=1/2`, `--shard=2/2`). While iterating only the affected files. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's or Resend's API or to production; public documentation may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- A hook refuses edits of `prisma/migrations/`, lock files and CI files by the editing tools: a new migration is made by Prisma's own tool. No transaction control inside a migration.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- No lock file and no CI file changes; no new dependency without a ruling.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: the order's life as a table of stages and events, and the moment it becomes a purchase, with the readers of R1; the table of R2 at the start and again at the payment, with what each subscription state gives (R4.2); the lock and why two of anything cannot happen; the public routes with their contracts, codes, limits and cross-origin rule; the account holder's address step by step and the codes that go to the site; the return address, what carries the secret in it and who could see it on the way (analytics, logs, a referrer), and what 2.2 has to do about it; the conditions of R8 and an attack on each; the letter and its link: what issues it, what kills it, how the limit is counted; the text of the letter and of the page of R10; the job of R11; the migration, column by column, and what the code of today does with it; what the hand check needs; how large the change is, in files, and whether it reads as one pull request; what the owner has to know; anything here the tree contradicts.
