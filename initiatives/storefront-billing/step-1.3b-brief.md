# Step 1.3b — brief for the session that starts it

Not a contour and not a prompt: what is known on 2026-12-29, for a session that has only the repository. The step starts with a contour and the owner's answers, as every step (`/step`).

## What the step delivers

1. **Emails**, one per event and only once: the subscription is active, a charge failed, access is closed, the subscription is canceled, a one-off period ends in 3 days, the program was closed for good. English (D-11 Q11, SB-10).
2. **"Try again with this card"** and **"pay with a new card"** for an athlete whose charge failed (D-26). The server part; the screen with the buttons is 2.3.

Not in it: the wall's button (SB-139, step 2.3), a raised price for present subscribers and SB-164 (step 3.1, open with the owner), the release.

## Where to read

- The rules: `decisions.md` D-3, D-11, D-26, D-28, D-29; `domain-model.md` §4 and §7.
- The code: `packages/api-server/src/endpoints/billing/README.md`, "The hourly run", "A charge", "What the log says", and the 1.3b line of its step list. The mail sender is in `packages/api-server/src/infrastructure/email/`, with a README.
- What 1.3a left: SB-161 to SB-168 in `deferred.md`.

## What it has to solve

- **An email is sent once.** The hourly run, the webhook and a purchase start can all move the same row, and a run can be cut off after the write. The record of what was sent has to be written with the event. Expect a migration.
- **"Try again" inside the 24 hours (SB-167).** `renewSubscription` in `renewal.ts` makes one attempt under the rules of the run, and answers `NOT_DUE` while `nextChargeAt` lies ahead. After a decline it does, so the athlete's own attempt needs a rule: may it come before the automatic one, and does it use that one up?
- **3-D Secure (SB-166).** Without the athlete a charge that asks for it is closed as `CHALLENGE`. When the athlete repeats it himself, the page can be shown to him, and a payment on that page has to be found also when its message is lost.
- **The last 24 hours of the grace (SB-165).** One missed run there loses the only automatic repeat. "Try again" covers it.
- **The price of a new card.** An athlete in the grace who pays with a new card starts an ordinary purchase, and that takes the price of today from the price row without a word. A charge of the old card takes the price he bought (D-29.2). Recommended: in the grace a new card pays his own terms too. This is money, so it is the owner's to confirm.
- **The program closed for good (D-29.4).** Nothing is charged and the access ends with the period; the email is the only way the athlete learns of it.

## Questions for the contour

1. Does the athlete's own repeat replace the automatic one or come on top of it?
2. How often may he repeat? Every attempt is a request to his bank.
3. A new card in the grace: his own price or the price of today?
4. The mode, and whether he wants a hand check at the end. In 1.3a both reviews found real faults in a full run.

## Working on it

- Payments are checked by hand with a local Monobank that can decline: `docs/runbooks/local-stack.md` and `step-1.3a-hand-check.md`. Its test mode declines no card, so a decline is only seen there.
- The owner's test token stays on his machine, never in preview or production, and never in a cloud session (D-26).
- The api-server suite takes about seven minutes on four cores. Two shards on two test databases halve it; two runs on one database break each other's row counts.
- Merging code with a migration applies it to production at once (`db-migrate` runs on `main`). That merge needs the owner's word. The Vercel projects have no Git link, so a merge releases nothing.
