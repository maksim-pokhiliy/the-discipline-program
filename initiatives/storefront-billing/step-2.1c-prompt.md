/ai-shared:feature Help for a buyer who mistyped his address (storefront-billing 2.1c): the contact form of the site emails the head coach, and the admin changes a user's email.

# Step 2.1c — the contact form reaches a person, and the admin mends an address

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree. The step stands on the branch of 2.1b (`claude/billing-buyer-language`), which stands on 2.1a (PR #541); neither is merged yet.

## Why

A program is sold to a person without an account (D-33). His account and the letter with the link to set a password go to the address he typed. When it was wrong he can repair it on the page after the payment, and only while that page is his. After that the owner's rule is simple: he writes through `/contact`, and a person mends it. Today that way is broken twice: the form writes a row that nobody is told about (SB-181), and the admin cannot change an email (SB-182).

## Mission

1. **A message from `/contact` reaches the head coach by email**, as a lead does today.
2. **An admin changes a user's email** in the user's form, and the person at the new address can get in.

Not yours: the dialog and the page of the site (2.2); a reply from the admin to a visitor; merging two accounts; an address that a person changes himself; the languages of the admin and of the site; the letters of a subscription, except that they go to the right address.

## Read before planning

- `initiatives/storefront-billing/`: `step-2.1c-gate.md`; `decisions.md` D-33 (points 4 to 6); `deferred.md` SB-181, SB-182, SB-187; `step-2.1b-gate.md` and `step-2.1a-gate.md`.
- `packages/api-server/src/endpoints/cms/contact/**`; the two public routes of the site (`apps/marketing/src/app/api/public/{contact,lead}`); `packages/email/src/templates/lead-notification.tsx` and what 2.1b makes of the letters (words by language in `packages/email/src/words`).
- `packages/api-server/src/endpoints/iam/{users-admin*,user-creation,invite-token,password-reset,send-*,account-by-email,auth-service,recipient-name}*` with the tests; `src/endpoints/billing/{order-email-fix,order-status,order-answers,order-letter*,owed-email*,password-link,email-sending}*`; `src/endpoints/mobile-compat/{identity-resolver,shim-token,signin}*`; `packages/auth/src/auth-options.ts`.
- `packages/contracts/src/entities/iam/user/**`, `src/entities/cms/contact/**`.
- `apps/admin/src/modules/users/**`, `apps/admin/src/app/api/admin/users/**`, `apps/admin/src/lib/hooks` for users, and how the admin shows an error of a field and of a request.

## Rulings (the owner's are D-33; the rest are the planner's, 2026-12-31)

- **R1 — the letter about a message** goes to the head coach, in English, by the way the lead's letter goes: the same recipient, the same sender, the same words when there is no head coach. It holds the name, the way to reach the person, the program when one was named, and the message, each as the visitor left it and nothing of his as markup. It has a subject of its own, so that a question is told from a lead at a glance.
- **R2 — the form does not depend on the mail.** The row is written first; a letter that fails is one line in the log without a word of the visitor's, and the visitor reads the same answer as today.
- **R3 — only an admin changes an email**, where he changes the name and the role today. The head coach goes on reading the form. The address is trimmed and lower-cased, as at the creation.
- **R4 — a change is one act.** Under the lock that guards the account's links and in one transaction: the address moves; the mark that the address was confirmed goes; every session ends, on the web and in the iOS app; every link that waits in the old mailbox, to set a password and to reset one, stops working, and a dead one cannot bring a new letter to anybody. A failure changes nothing of the form, the name and the role included. The same address typed again changes nothing, ends no session and sends nothing.
- **R5 — an address that belongs to somebody** is refused with a sentence under the field, and nothing is changed. The address of a deleted account is free, as it is for a new user today. Two admins, or an admin and a purchase, at the same moment: one wins, the other gets the refusal, never a broken account.
- **R6 — one letter to the new address, after the change is written.** Without a password: a new link to set one. The limit of three letters a day does not stand in its way, because the ones before went to another mailbox. With a password: a short letter that says with which address he signs in from now on and that the password is the same. Each in the language of the account (2.1b), otherwise in English. The rule about a name that a buyer typed (2.1b, R9 there) holds here too. The old address gets nothing: it can be a stranger's.
- **R7 — a letter that did not go** does not take the change back. The admin sees that the address is changed and the letter is not sent, and has a way to send it again where one exists today.
- **R8 — nothing goes to the old address after the change**: no letter of a subscription that was owed before it, none that the buyer asks for from the page of his purchase, no link. What that page says of the address after an admin's change is true or says nothing.
- **R9 — an admin can change his own address**; his session ends like any other.
- **R10 — the form says what will happen** in one quiet line under the field: the person is signed out and gets a letter at the new address. English, in the voice of the admin.
- **R11 — the log** has one line for a change, with who changed whose and never an address.
- **R12 — no migration** is expected. If one is needed, say why at the gate.
- **R13 — words.** Every new sentence, in the admin and in the letters, is proposed in a table (key, English, Ukrainian where the letter speaks to a user); the planner edits it at the gate, and after it the texts are the contract. The Ukrainian says «ти», without a gendered past about the reader and without officialese.
- **R14 — documents that become false** change with the code: `docs/BOUNDED-CONTEXTS.md`, the README of billing where it speaks of the repair of an address.

## Scope fence

- **Touch:** `packages/api-server/src/endpoints/{cms/contact,iam}/**`, `src/endpoints/billing/**` only for R8, `src/mappers/iam/**`, `src/test/**`; `packages/email/**`; `packages/contracts/src/entities/{iam/user,cms/contact}/**`; `apps/admin/src/{modules/users,app/api/admin/users,lib}/**`; the documents of R14. A direct consumer of a granted change (an importing test, a story, a fixture of a changed type, a generated section) may change with it and is reported.
- **Do NOT touch:** `apps/{marketing,platform}/**`; the money: the state machine, the payments, the run; old migrations; `.dependency-cruiser.cjs`; `.github/**`; lock files and any `package.json` dependency; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`; the iOS repository.

## Sacred

An account never ends up with somebody else's mailbox by accident · no link and no letter reaches the old address after the change · an address is never lost: every account has one, and it is unique · the money rules · IAM reads no other context (`docs/BOUNDED-CONTEXTS.md` section 9) · the iOS wire contract · what the visitor of the site sees.

## Acceptance (each is a criterion with its edges)

- The message: with and without a program, a long one, one with markup and with line breaks; no head coach; the mail service is down; the row is there and the answer is the same in every case; a lead's letter does not change by a byte.
- The change: by an admin, by a head coach, by a coach, by nobody; a malformed, an empty, a too long address; capitals and spaces; the same address; one of another account, of a deleted one; the address alone and together with the name, the role and the coaches; a role change refused together with a valid address.
- After a change: the old address does not sign in and the new one does, with the same password; a web session and an app session of before are over; an invitation link, a reset link and a dead link of before do nothing; the password-less account sets its password by the new letter.
- The letter: with and without a password; for an account in `uk`, `en`, none; for a buyer whose name is not confirmed; after three letters in the last 24 hours; when the mail fails.
- Races: two changes to one free address at once; a change beside a purchase for the new address; a change beside a password being set by an old link and beside a reset; each has one of the two allowed ends, and the account is whole.
- A buyer whose address an admin changed: a letter owed before the change and not sent yet, the letter he asks for again from the page of his purchase, the repair he tries himself there.
- The form: the field in edit and in create mode, for an admin and for a head coach, the refusal under the field, the line of R10, the state while saving.
- Everything else answers as before; the suites that exist stay green, apart from the tests of what a ruling changes.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the admin, platform and marketing builds.

## Environment and standing constraints

- A cloud container: no Docker daemon, no `task`. `export PATH=/opt/node24/bin:/opt/node22/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_c_test`, `tdp_d_test`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; the whole of it goes in four shards on four databases (`--shard=1/4` and so on). Other packages: `SKIP_ENV_VALIDATION=1 pnpm vitest run --no-cache --maxWorkers=2 --project <name>`. While iterating only the affected files; after a red run only what was red. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank's or Resend's API or to production; public documentation may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- A hook refuses edits of `prisma/migrations/`, lock files and CI files by the editing tools.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: how the change of an address runs step by step, which locks in which order and what each race ends with; what happens to every kind of link and session; which function of the tree does which part today and what is shared with the buyer's own repair of 2.1a (`moveAddressInTx`, `withdrawLinksInTx`); where the letter to the new address is sent from, given that IAM reads no billing; what the buyer's page says of the address after an admin's change; the table of every new sentence; what the admin sees when the letter did not go; what the hand check needs; how large the change is, in files; what the owner has to know; anything here the tree contradicts.
