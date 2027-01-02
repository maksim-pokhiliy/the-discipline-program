/ai-shared:feature The subscription in the athlete's profile (storefront-billing 2.3a): a card for every subscription with its state, the amount and the day of the next charge, the cancel, and during a failed charge the payment with a new card and the repeat with the same card, in the language of the letters; and the facts the server owes that screen, the right amount after a price raise among them.

# Step 2.3a — the subscription in the profile

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

1. **The facts.** `GET /api/platform/athlete/subscriptions` tells everything the card says, so that a reload shows the same card (SB-231), and every amount in it is the one that was or will be charged.
2. **The section** in the profile: every state of `step-2.3-screens.md`, part A, in the words of `step-2.3-copy.md`, in the language of the letters (D-36).
3. **The cancel** with its dialog.
4. **Two ways out of a failed charge:** a new card on monobank's page and the repeat with the same card, each pressed once and never twice by the machine, with a true answer to every end: paid, declined, the bank asks to confirm, no answer yet, payments down.
5. **Back from the bank:** whoever returns from monobank's page or from the bank's confirmation sees "checking" and then what really happened, also when monobank's message never comes.
6. **The way to the site and to the coach** for everything that is sold or asked about elsewhere.

Not yours: the closed program on the timetable and on a workout, the line about an overdue payment (2.3b, which builds on the words, the addresses and the facts of this part: leave them where 2.3b can take them); the dialog of the site (2.2); iOS; the coach's and the admin's screens; a history of payments; the letters' texts.

## Read before planning

- `initiatives/storefront-billing/`: `step-2.3-gate.md`; **`step-2.3-screens.md`** part A and **`step-2.3-copy.md`** (the spec of what is seen and read); `decisions.md` D-26 to D-36; `deferred.md` SB-139, SB-143, SB-146, SB-231; `step-1.3b-gate.md`, `step-1.3b-hand-check.md` (how to bring a local subscription into any state); `step-2.2-gate.md` and `step-2.2a-prompt.md` R5 to R9 (a parallel step that moves the formatting of days and amounts and teaches the site `lang`). `docs/planner-discipline.md`, ADR 0047.
- `packages/api-server/src/endpoints/billing/**` with its README: `subscription.ts`, `own-subscriptions.ts`, `own-charge*.ts`, `grace-terms.ts`, `renewal-{reads,rules,claim,decline,outcome}.ts`, `subscription-{now,end,closed-reason,state-machine}.ts`, `purchase*.ts`, `confirmation-page.ts`, `order-{answers,questions,addresses}.ts` (the same question about a payment, asked for a stranger's order), `owed-email-*.ts`, `email-sending.ts`, `upcoming-ends.ts`; `src/mappers/billing/**`; `src/endpoints/iam/index.ts`.
- `packages/contracts/src/entities/billing/**`; `packages/errors/src/**`; `packages/api-client/src/**`; `packages/query/src/**`; `packages/api-routes/src/**` (idempotency, limits, no-store); `packages/email/src/{format,words}/**`; `packages/shared/src/helpers/**`.
- `apps/platform/src`: `app/athlete/**`, `app/api/platform/athlete/{purchases,subscriptions}/**`, `modules/athlete-profile/**`, `lib/{api,hooks,words,server,components}/**`, `lib/post-with-timeout.ts`, `lib/language-choice.ts`, the Sentry setup, `src/test/**`, the sign-in pages as the one place that already speaks two languages; the platform's README.
- `.dependency-cruiser.cjs`, every rule that names `billing`, `iam` or `platform`.

## Rulings (the owner's are the decisions and the answer in the gate record; the rest are the planner's, 2027-01-02)

- **R1 — one answer carries the card.** The screen decides nothing about money from dates and flags: what it has to say comes as facts of the list. Besides today's fields it must learn: the price to show (R2); the day of the next charge, or that none will come (R3); the hour of our own repeat, or that none is left; whether a card is stored; why it cannot be paid for when it cannot (off sale, closed for good, covered by another subscription, a free program already used: `NOT_FOR_SALE` has its reasons as a contract type, SB-146); who gave the access, as a fact made for this screen (paid, given, free) and not the raw provider, whose absence a test guards today; a payment that is going on (R6); the product's slug or the address made of it. No fact that nobody shows. Names and shape are the design's; `currentPrice` has no reader yet and may change its meaning or its name. The list stays a read: no call to monobank, no variable needed.
- **R2 — the amount is the true one.** A renewing subscription shows what the next charge will take: the sold terms (D-30), not today's price of the product. After a price raise today's code shows the new price while the old one is charged; that is the bug to end, with a test that raises a price. In the grace: the amount that is owed. One period or cancelled: what was paid for the period he has. Given or free: none. The letters, the charge and the card never name three different amounts for one payment; say where each takes it from.
- **R3 — a charge is promised only when it will come.** Where the run would not charge (`isClosedForGood`: the program is closed or he is out of it; any other reason the run knows) the card shows the state "renews, but the charge will not come". A pause from the coach stops no charge (D-29.7) and changes nothing on the card. Between the end of a period and the hourly run, and when the run is late by a day, the card says nothing false: say what the list answers then.
- **R4 — the way to pay from outside the grace** is the site: `action.payNext`, `action.buyAgain`, `action.renew` open the program's dialog there, `action.coach` the site's contact page, all in the same tab, with the language of the card in the address the way the letters do it. The address is made on the server from the site's own origin and the slug. Say whether the site shows every program that `canPay` says can be bought, and what he sees when it does not. Under each button to the dialog stands `site.sameEmail`.
- **R5 — the language** is `User.locale` by the rule of the letters (`letterLanguageOf`): who never bought reads English. The page picks the set on the server and hands it down (ADR 0047); nothing is chosen in the browser, nothing flashes, and the dictionary of the other language does not travel to the browser. The section, the dialog and every message of theirs are in that language and carry `lang`; the rest of the page stays English. If this takes a workaround, stop and say so: the owner made it a condition.
- **R6 — a payment that is going on** is a fact of the server, whoever started it and in whichever tab: a charge of the run or of his own without an answer; the bank's confirmation with its page and its hour; his return from a payment page (R8). A monobank page he opened and left without paying is not one: both ways to pay stay open to him, and the server already gives the same page back.
- **R7 — one press, one request.** "Pay with a new card" is `POST purchases` with the terms of the grace in the auto-renewing form and leads to monobank's page in the same window. "Try this card again" is `POST subscriptions/[id]/retry`, one `Idempotency-Key` for one press. Neither is repeated by the client on its own, and the client waits longer than the server may reasonably take (SB-143; today it gives up after 5 s and repeats). While a press of his waits, everything on that card is locked and the other cards work. The ends:
  1. `PAID`: the card is a renewing one with "paid just now";
  2. `DECLINED`: "declined just now" with the tries that are left, or "no try left";
  3. `CONFIRM`: the browser goes to the bank's page at once; who comes back without confirming finds the state "the bank asks him to confirm", whose button opens the same page;
  4. `IN_PROGRESS`, an answer that never came, a lost connection: the list is read again and the card shows what it says. An unknown end is never shown as a decline, as a success or as "nothing was paid";
  5. `PURCHASE_IN_PROGRESS`: the client asks again by itself a few times while the button waits (a new key each time, since the old one replays the refusal), then shows `around.earlierPayment`;
  6. `PAYMENT_PROCESSING`: the list is read again; where it does not show the payment, `around.earlierPayment`;
  7. `PAYMENTS_UNAVAILABLE`: `around.paymentsDown`, no repeat and no error report from the browser (SB-146);
  8. every other refusal means that the card on the screen is old: the list is read again and the card shows the truth; where nothing has changed or the server failed, `around.paymentsDown`.
- **R8 — back from the bank.** The address monobank and the bank return him to says which payment he comes from, so that the profile can ask about it: paid, not paid, still checking. That answer needs no secret (he is signed in and the payment must be his), tells nobody about another athlete's payment, and behind it the server asks monobank by itself, as the status of an order does, with the same restraint, so that a lost message does not leave him before a spinner. "Nothing was paid" is said only on the bank's word, a page that still awaits payment included, and never because of a pause in our own knowledge. The mark leaves the address once it is read: a reload, the browser's Back and a shared link behave as the plain profile. After the checking has gone on for a while the card falls back to what the list says, without a false sentence.
- **R9 — the card stays true by itself.** While something is going on the list is read again every few seconds, for a few minutes and only while the page is visible, and once more whenever he comes back to the tab. Otherwise the page makes one request for it. A page restored by the browser's Back from monobank is usable and not frozen in "opening".
- **R10 — the cancel** is asked in the dialog, sent once, and the card shows the server's answer. With a failed charge it closes the access at once and the card becomes a closed one. A refusal because the subscription has just changed reads the list again behind the dialog. Who cancels in another tab sees it here at the next reading.
- **R11 — who has no subscription** sees the profile as today: no section, no heading, no flash of placeholders when both answers come together, no error of ours when only his profile is there.
- **R12 — the same look as its neighbours.** The page's own card, heading and alert patterns first; no control, colour or size by hand where the theme has one. The pieces that 2.3b needs (the words, the addresses, the chip's icons) stand where it can take them.
- **R13 — by keyboard and by ear.** The focus goes to `dialog.keep`, back to the button after "keep", and to the changed card after a cancel. What changes by itself is announced once, not at every reading. A waiting button says so. Reduced motion is respected. The icons are decoration.
- **R14 — the days and the amounts** are written by the functions of the letters. They move to a place the browser may import, without a change of behaviour and with their tests; 2.2a moves the same: take its place and names when the planner gives them, otherwise propose. No second implementation.
- **R15 — privacy.** No address of a payment page, token or email reaches Sentry, the analytics or a log. Say what each records on this page.
- **R16 — documents that become false** change with the code: the billing README (the list, its fields, "no screen calls them yet", the return address), the contracts' README, the platform's README where it names the languages of its pages, `docs/` where they describe the routes. Say whether this step needs an ADR; the recommendation is none.

## Scope fence

- **Touch:** `apps/platform/src/{app/athlete,app/api/platform/athlete,modules/athlete-profile,lib,test}/**` and a new module for the subscription where the design wants one; `packages/contracts/src/entities/billing/**`, `packages/contracts/src/common/**` for a period in words; `packages/api-server/src/endpoints/billing/**` and `src/mappers/billing/**`, `src/endpoints/iam/**` only to read a user's language; `packages/api-client/src/**` and `packages/query/src/**` for a limit of one request and the absence of a repeat; `packages/shared/src/helpers/**`; `packages/email/src/format.ts` with its importers for the move of R14, without a change of any letter; `packages/mui/**` and `packages/ui/**` only for an additive prop; the documents of R16. A direct consumer of a granted change (an importing test, a fixture, a story) may change with it and is reported.
- **Do NOT touch:** `packages/api-server/prisma/**` (no migration in this step: one that turns out to be needed is a point for the planner); when and what is charged, the run, the webhook, the settlement and the rules of a sale, beyond reading them and beyond R8's question; `packages/email/**` beyond the above; `apps/marketing/**`, `apps/admin/**`; the timetable and the workout (`modules/plan-timetable`, `modules/athlete-session`, `lib/components/subscription-wall*`, `endpoints/lms/**`); `packages/api-routes/src/legacy-shim/**`; `.dependency-cruiser.cjs`; `.github/**`; lockfiles and `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*` but `.env.example`; the iOS repository.

## Sacred

Money: nobody is charged twice by one press, by a repeat of the client or by an unclear answer · the amount on the card is the amount that is charged · nothing that is unknown is told as known · an athlete sees his own subscriptions and payments only · the card's token, its ciphertext and the raw provider never leave the server · the letters, word for word · the order's own status and its secret · the boundary rules · the profile of an athlete without a subscription.

## Acceptance (each is a criterion with its edges)

- Every row of the tables of part A, with its chip, price, lines, actions, notes, locks and order, in both languages; every string of the copy in its place and no other text in the section.
- The list for every kind of row: renewing, one period, cancelled, in the grace in each of its phases, closed for each reason, given, free, covered, off sale, closed for good, of a deleted product, without sold terms, without a price; after a raise and after a cut of the price; before, at and after each date that matters, the hour between the period's end and the run included.
- The price, the day and the hour equal to those of the letter about the same event; a period of one and of many, every unit, both languages.
- Each end of both presses by R7 and each way to fail; a double press; two tabs; two cards; a press while another payment is going; the client's limit; what the server received, counted.
- Each way back by R8: paid, declined, still awaiting, held, expired, no message from monobank, monobank down, another athlete's payment, an unknown or malformed mark, a payment of an old grace, a second return with the same address.
- The cancel in each state, its refusal, its failure, the closed dialog, the repeat; what the dialog says while a payment is going.
- The language: bought in Ukrainian, in English, never bought, a code without a set; no English word inside the Ukrainian section; `lang`.
- No subscription; the list fails and the profile does not, and the reverse; the slow list.
- The keyboard and the announcements of R13; 390 px and a desktop with the longest strings of both languages.
- The existing tests of billing, of the profile and of the sign-in pages stay green; one that contradicts this file is named with the passage.

## Questions the design must answer (the planner rules at the gate)

1. What the list answers today for each state of the tables, field by field, and what is missing or untrue.
2. What the run really does with each renewing row at its hour, so that R3 promises neither too much nor too little.
3. What monobank returns him to, with which status, after paying, after a decline, after leaving the page and after the bank's confirmation, by our code and its tests and by monobank's documentation; how long its answer may lag.
4. How the status of a payment of a signed-in athlete is built out of what the order's status has, without a second copy of the settlement.
5. The limit of time of the client for the two presses, out of what the server may take.
6. The size of what the section adds to the profile's bundle, and that the other language is not in it.
7. What of this can only be checked by hand.

## Done

The acceptance holds, the battery is green (types, lint, format, dependency rules, the tests of every touched package, the platform's build), the documents of R16 say what the code does, and the planner has walked every state of part A in a browser on a phone's width and on a desktop in both languages against the local bank of `step-2.1-hand-check.md`.
