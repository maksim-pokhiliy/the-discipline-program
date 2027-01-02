# Step 2.1b — gate record

**The step.** The buyer reads his language on the platform: the pages without a sign-in and every letter, in Ukrainian and in English. With it go the rule about an account that never got a password (D-34) and the name that a stranger types (SB-185). Prompt: `step-2.1b-prompt.md`.

**His answers.** 2026-12-31, the day after 2.1a was built: «привет. сегодня времени на чек-лист нет, поэтому начинай пожалуйста следующий шаг и делай его от начала до конца, контур читать не буду, режим/размер/правила мержа те же. пройду чек-листы двух шагов когда сделаешь следующий. спасибо!» So:

- the mode is full and the calibre is full, as in 2.1a; stock, a cloud container;
- his hand check is at the end, and it is one check of two steps: 2.1a and 2.1b;
- branches are pushed, the pull request is opened, documents are merged; the pull request with the code waits for his check and his word;
- he does not read the contour, so what is his to rule the planner rules under his veto and names in the handoff. A departure from the architecture would wait for him.

At 14:03 UTC he made it wider: «вот это касается двух шагов - шага 2.1b и того что после него, я вернусь через сутки». So 2.1c runs the same way right after this step, and he gets the checklists of 2.1a, 2.1b and 2.1c together.

The same day, on the card «списывать ли дальше, если покупатель так и не поставил пароль?», he chose «Остановить» (D-34). The card's example: «Купил 1 января за 1000 UAH, пароля нет к 29 января: второй раз не спишем, пришлём письмо.»

## The contour, 2026-12-31 (not read by him, by his word)

- **Delivers.** A base for languages without a CMS; the sign-in, set-password, forgotten-password and reset pages in Ukrainian by default with a switch to English; every letter to a buyer in the language of his last purchase; no renewal on an account without a password; no typed name in a letter while the account has no password; one frame for the pages (SB-188).
- **One pull request**, on top of #541, with one additive migration. It is merged after #541.
- **Out.** The cabinet, the admin and the site keep their languages; the platform's words are edited in code until they get their place in the admin.
- **His check, the idea.** Open the sign-in and the password pages, switch the language, buy with a command in each language and read the letters in the local mailbox, end a period without a password and see that nothing was charged and one letter came.

**Ruled for him in the contour, under his veto.**

- A page speaks the language of the letter it was opened from; opened by hand, the one chosen last in this browser; otherwise Ukrainian.
- The language of the last paid purchase holds for all letters to that person. Example: the first program bought in English in January, the second in Ukrainian in March; from March on everything comes in Ukrainian.
- An invitation by a coach or an admin stays English, as today, and opens the page in English; the switch is on the page.
- A password reset for somebody who never bought comes in the language of the page he asked from.
- The rule about the password holds for every subscription that renews by itself, also when the account came from a coach's invitation.

## The plan gate, 2026-12-31 (claude)

The design and the plan are ratified: 20 tasks, about 90 files, one pull request, one additive migration. No question in them is one of architecture.

**How it is built.**

- A language is one set of plain sentences with named places and plural forms. The letters keep theirs in `packages/email`, the pages theirs in `apps/platform`; one helper in `@repo/shared` fills both. A third language is two sets and one line in each list. `@repo/email` gets its first dependency inside the monorepo, so the lock file changes by those lines.
- The sign-in and the forgotten-password page are drawn by the server on each request, because their language depends on the address and on what the browser remembers. The cabinet stays as it is.
- The language of an account is written when a payment is first recorded, never by an unpaid order. A letter fixes its language and the program's title when it is owed, so a repeated try is the same letter.
- The renewal without a password stops inside the claim, after everything that waits (a page he is paying, a charge without an answer, a program closed for good) and before anything that asks monobank.

**Ruled at the gate.**

- The mark "this name was typed by whoever paid" stands on the account itself. The design wanted IAM to read the orders of billing; IAM reads no other context (`docs/BOUNDED-CONTEXTS.md` section 9), so the account carries the fact.
- Without a name the page of the link says «Привіт», not «Привіт, address»: a long address does not fit a phone, and every buyer would have met it.
- Measured: without a network the sign-in library sends the window to an error address instead of answering. The page asks first and says so in its own words.
- The proxy remembers a language only from the load of a page. Next hides its prefetch mark from the proxy, so the browser's own header decides.
- A link sent before the release opens in Ukrainian, or in the language chosen in that browser. Such links live 72 hours at most.
- The program's name stands in the letters as «Name», without the word «програма»: one day a product can be a set of programs.
- What monobank's page and its receipt say about a purchase stays English and is decided with the screens of the site (SB-190).

**What he should know.**

- After the first letter of the new kind ("not renewed, because there was no password") the older code of the server sends no letters until that one has left. `docs/DEPLOY.md` says it.
- A renewal stopped for want of a password does not come back by itself: the card is dropped, and the person buys again.

## Built and reviewed, 2026-12-31

- **What stands.** Branch `claude/billing-buyer-language` on top of #541, verified at `8ee3092b`. One additive migration: a language on the account and on the row of a letter, the mark that a name was typed at a purchase, one new kind of letter. No new variable. The contract and the tests from the prompt came before the code, and no code agent touched them; the 276 texts of the two languages were compared with the ratified table by a script.
- **The first review** (three readers, two refuters, one breaker; 44 candidates, 22 rows) found no charge without a password, no lost money and no lost access. Closed: a rollback that `docs/DEPLOY.md` called harmless; a letter without its link that promised a renewal without the condition; a password in the address of a form that was sent before the page's scripts came; the check of the address a sign-in returns to, older than the step and made stricter.
- **The second review**, by agents that had not seen the first (41 candidates, 14 rows), found no defect of money, access or privacy. Closed: sentences of the documents about a rollback, one more hole in the same check, a missing timeout.
- **The planner's own check at `8ee3092b`:** 6,847 api-server tests, 5,832 in the other projects, types, lint, boundaries, format, the builds of the platform and the admin. No sentence of the Ukrainian set is in the browser's files. The migration applies to an empty database and leaves no difference to the schema.

**Ruled on the way, under his veto.**

- Without a name we can trust, a page and a letter say "Привіт" and nothing after it. The name a buyer typed is used once he has set a password.
- An amount is written `1 000 ₴` in Ukrainian and `1,000 UAH` in English.
- Without a network the sign-in says so. Until now it threw the visitor to an error page.
- The error and not-found pages stay English.

**Every text** is in two files: `apps/platform/src/lib/words/uk.ts` for the pages and `packages/email/src/words/uk.ts` for the letters, with the English beside each.

## The handoff

Pull request [#547](https://github.com/maksim-pokhiliy/the-discipline-program/pull/547) on top of #541, pushed at `8ee3092b` on 2026-12-31. The three parts of 2.1 have one checklist, `step-2.1-hand-check.md`, walked on the branch of 2.1c, which holds all three. The planner walked its items 1 to 21 in a browser at `639a3f2a` with the local bank and mailbox; item 22 needs the owner's test token. The merge waits for his word, applies the migration to production by itself and comes after #541.

- [x] The pages without a sign-in in Ukrainian, the switch, the choice that stays (item 10)
- [x] A purchase in English beside one in Ukrainian (item 11)
- [x] A forgotten password in the language of the purchase (item 12)
- [x] The name only after a password is set (item 13)
- [x] A renewal with a password (item 14)
- [x] No renewal without one, and its letter (item 15)

**His check, 2027-01-02.** «чек-лист прошёл, всё работает идеально, можем релизить» (10:01 UTC); asked about both checklists, he answered «прошёл оба», and to the scope of the release «да, всё верно» (10:04 UTC).

**Merged** on that word on 2027-01-02, squash `c29c7c33`. Its migration `20261231144152_storefront_billing_buyer_language` is on production. Before the merge, and after the reviews, one test helper of the letters was rewritten for the code scanning of GitHub: `packages/email/src/test/letter-reading.ts` takes the tags out with `split` and `join`, and reads the same.
