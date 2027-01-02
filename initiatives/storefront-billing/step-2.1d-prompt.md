/ai-shared:feature One letter three days before the paid period ends to a buyer who has not set a password (storefront-billing 2.1d).

# Step 2.1d — the reminder to a buyer without a password

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree. The step stands on `main` at `afe68229` or later.

## Why

A buyer without an account gets one after the payment and sets its password by the letter about that payment (D-33). Without a password by the end of the paid period nothing is charged a second time: the card is dropped and the program has to be bought again (D-34). The letter after the purchase says so once; the next word comes when it has already happened. The owner wants one reminder before it (D-35).

## Mission

**Three days before the end of a paid period that would renew by itself, a person whose account still has no password gets one letter**: until when the program is open, that without a password the subscription does not go on, and a button that sets one.

Not yours: what is charged and when; the letter after the stop; the reminder of a purchase without a renewal (`ENDS_SOON`); the pages behind the link; the admin; the site.

## Read before planning

- `initiatives/storefront-billing/`: `decisions.md` D-29, D-31, D-33, D-34, D-35; `step-2.1b-gate.md`, `step-2.1c-gate.md`; `step-2.1b-prompt.md` for the voice of the letters.
- `packages/api-server/src/endpoints/billing/`: `upcoming-ends.ts`, `billing-run.ts`, `owed-email*.ts`, `email-sending.ts`, `password-link.ts`, `renewal-claim.ts`, `order-letter*.ts`, `order-email-fix*.ts` and every place that reads a letter by its kind; their tests, `reminder-of-end*`, `no-password-letter*`, `password-letter*` and `renewal-without-password*` first.
- `packages/api-server/src/endpoints/iam/{invite-token,address-change,send-*}*` and the retention of dead links.
- `packages/email/src/templates/subscription-{wording,notice}*`, `packages/email/src/words/{uk,en}.ts`, the wording tests.
- `packages/api-server/prisma/schema.prisma` and the migration of 2.1b; `docs/DEPLOY.md` ("The hourly run", "Turning payments on", "Rollback procedure"); the README of billing.

## Rulings (D-35 is the owner's; the rest are the planner's, 2027-01-02)

- **R1 — who.** A running subscription that renews by itself, is not cancelled, is paid through Monobank and belongs to a living account without a password. The test for "without a password" is the one that stops the renewal (D-34), not a second one.
- **R2 — when.** In the hourly run, from three days before the end by the same calendar as the two notices that exist, and never after the end. A subscription that is already inside the three days when the code goes live gets it at the next run. A period that is itself three days or shorter gets none, as with `ENDS_SOON`.
- **R3 — once** per subscription and period, whatever happens twice: two runs at once, a run that was cut off, a letter that the mail refused and took later.
- **R4 — only what is true when it leaves.** Between the moment it is owed and the moment it is sent he can set the password, cancel, be refunded, pay again, or the program can be closed for good: then it is not sent. A program closed for good has its own notice, and that one comes alone.
- **R5 — the button works on arrival.** Its link is made the way the link of the letter after the purchase is made, lives as long, and replaces the one before it. That the links of older letters stop is today's behaviour; the page of a dead link offers a new letter, and it has to work for a person who came from this letter too. Three letters he asked for himself in the last 24 hours do not hold this one back; say what it does to that limit. Say what happens to a person with two subscriptions that end on one day, and recommend.
- **R6 — no promise we do not keep.** The letter does not say that the card will be charged on a day unless that is what the run does once the password is there; it names the program, the last day of access and the condition. Where the sum and the day of the next charge are known facts, propose whether to name them.
- **R7 — the words.** In the language of the account, as every letter of 2.1b; a greeting without a name while there is no password. Every new sentence goes into a table (key, English, Ukrainian); an existing sentence is used where it says the same. Ukrainian says «ти», no gendered past about the reader, no officialese. The planner edits the table at the gate, and after it the texts are the contract.
- **R8 — everything that treats a letter with a link specially knows this one**: the repair of an address by the buyer, a change of the address by an admin, a new letter asked from a page, the cleanup of old links, the log without an address and without a link.
- **R9 — the money rules stay.** The run charges, stops and ends exactly what it did. A failure of this notice is reported like the others and stops nothing else in the run.
- **R10 — one additive migration** for the new kind of letter, in the shape of the one of 2.1b. Say what the code before this step does when it meets a row of the new kind, and write that into the rollback section of `docs/DEPLOY.md`.
- **R11 — documents that become false** change with the code: the README of billing, `docs/DEPLOY.md`, the list of letters wherever it stands.

## Scope fence

- **Touch:** `packages/api-server/prisma/schema.prisma` and one new migration; `packages/api-server/src/endpoints/billing/**`; `packages/api-server/src/endpoints/iam/**` only for R8; `packages/api-server/src/test/**`; `packages/email/**`; the documents of R10 and R11. A direct consumer of a granted change (an importing test, a story, a fixture of a changed type, a generated section) may change with it and is reported.
- **Do NOT touch:** `apps/**`, except a consumer as above; the state machine and the payments; old migrations; `.dependency-cruiser.cjs`; `.github/**`; lock files and any `package.json` dependency; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`; the iOS repository.

## Sacred

Nobody is charged, stopped or closed otherwise than today · no letter twice · no letter that is false when it leaves · no link reaches an address that is no longer the account's · a link never stands in a log or in the database in the open · a person with a password gets nothing of this.

## Acceptance (each is a criterion with its edges)

- Without a password, renewing, three days before the end: one letter, with the button and a link that sets the password; at four days nothing; at two days and at one hour the letter still comes when none was sent; after the end nothing.
- With a password, cancelled, without a renewal, in the grace, ended, a deleted account, a subscription that is not Monobank's: nothing.
- The next run, two runs at once, a run again after a mail failure: still one letter.
- The password set, the subscription cancelled, the payment refunded, the program closed for good, the account deleted between the owing and the sending: no letter.
- The period moved by a new payment: the old letter does not go, and the new period gets its own.
- A period of three days or less gets none; one of a week gets one.
- The link: sets the password; then the subscription renews on its day as any other, and the letter of D-34 does not come; the link of the letter before is dead; a dead link of this letter brings a new letter.
- The address repaired by the buyer or changed by an admin before the sending and after it: nothing of this letter works for, or goes to, the old mailbox, and the person at the new one is not left without a way in.
- The words in `uk`, in `en` and without a language; a title with a translation and without; no name.
- Two subscriptions of one person that end on one day: as ruled at the gate.
- The migration on an empty database and on one with rows; no difference to the schema after it.
- Everything else answers as before; the suites that exist stay green.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform and admin builds.

## Environment and standing constraints

- A cloud container: no Docker daemon, no `task`. `export PATH=/opt/node24/bin:/opt/node22/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_c_test`, `tdp_d_test`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; the whole of it goes in four shards on four databases (`--shard=1/4` and so on). Other packages: `SKIP_ENV_VALIDATION=1 pnpm vitest run --no-cache --maxWorkers=2 --project <name>`. While iterating only the affected files; after a red run only what was red. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's or Resend's API or to production; public documentation may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- A hook refuses edits of `prisma/migrations/`, lock files and CI files by the editing tools.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: where in the run the notice stands and under which locks the letter and its link are written; what each race of R3 and R4 ends with; whether the letter is a kind of its own beside `ENDS_SOON` and what it shares with it; what happens to the links and to the limit of letters; two subscriptions of one person; the table of every sentence; what the older code does with the new kind; what the hand check needs; how large the change is, in files; what the owner has to know; anything here the tree contradicts.
