# Step 1.3b — gate record

**The step.** The athlete hears of what happens to his subscription by email, and an athlete whose charge failed pays by himself: again with the stored card, or with a new one. Prompt: `step-1.3b-prompt.md`. Mode full, calibre full, stock (a cloud container).

## The contour, 2026-12-29

Sent to him with the mode and the check as his own file of the same day has them ("payment steps go in full mode, a separate executor and two reviews; at the end he checks on the working branch by a checklist"), and with the words that he says so if this step is different. Six questions, each with a recommendation; the example was a program for 1200 UAH, a charge declined on 26 January at 10:00, the automatic repeat on the 27th, the end of the grace on the 28th.

1. **The athlete tried again himself on the 26th and was declined. Does the automatic repeat of the 27th stay?** Recommended: yes, and his attempts do not prolong the grace. «да».
2. **How many times may he try?** Recommended: five in a grace, then only a new card. «не знаю. а сколько можно повторять например у Stripe?» He was told that Stripe advises at most eight repeats of one payment (<https://docs.stripe.com/declines/card>), so five of his and one of ours stay under it. «да, берём 5».
3. **A second email in the grace, after the repeat was declined ("access closes tomorrow")?** Recommended: yes. «да».
4. **An email after every successful renewal, with the amount and the next date?** Recommended: yes. «да».
5. **When does he learn that his program was closed for good?** Recommended: three days before the period ends, and auto-renewal goes off with that email; a program that comes back later has to be bought again. «ок».
6. **The product is off sale and a subscriber's card was declined. Is a new card accepted?** Recommended: yes, at his old price, unless the program is closed for good. «ок».

The answers are D-31.

**His check at the end.** Yes, by the rule of his file. Proposed scenario: with the local bank a decline and its email, his own repeat declined and paid, a confirmation page left open, a new card after a raise, a closed program, no second email of the same kind; then a repeat in Monobank's test mode.

**What goes out:** the push, the pull request, the docs (his standing word). **What waits for his word:** the merge of the code, which also applies the migration to production, and any release.

## The plan gate, 2026-12-29

Stages before it: one research agent, one agent for design and plan, both fresh; the planner read the three artifacts whole and the code they lean on. The design has 15 tasks in one pull request: one table for owed emails, one nullable column that names who started a stored-card charge, one endpoint, no new error code. Rulings R1 to R15 are in the prompt; these are the planner's on what the research and the design found.

**On the record of an attempt.** A stored-card charge records who started it, the run or the athlete. The hour of an open confirmation page is a moment stored on the attempt and compared by whoever asks; it never waits for a question to the bank, except that a page over its hour is read once before a new charge. The hour is only for a page known to wait: an attempt without any answer may have taken money, holds the automatic repeat until it is known and is not counted meanwhile. When a page is over, or the run closes its own charge as a 3-D Secure demand, `invoice/remove` is tried once; a payment that comes all the same is applied, to the owed period or to the next one. A page paid late is asked about for three days, at most 26 times. An attempt that the bank refused for a reason other than the card is not counted.

**On a new card.** The old terms hold in the grace whatever the price row says, a price lowered to 0 included. "Already covered" still refuses, and the currency is judged on the old terms. A one-off payment in the grace drops the renewal and the card, as before. A start that finds his confirmation page waiting removes it and reads it: dead, the start goes on; still waiting, 409 until the hour is over.

**On the emails.** "Last day" is owed when the run's own repeat was declined by the card or found no card, never after an outage. "Closed" is owed by whichever writer ends a grace that ran out, a cancel and a refund included. The cancel and its email are one transaction. Without a card the "charge failed" email promises no charge. "Ends soon" for a product that cannot be bought again leaves out how to pay. The facts are stored with the event and the address is read at the sending; an email is tried right after the answer to a request and by the run otherwise; no try after 23 hours from the first. Billing never reads the email variables before it sends, so a wrong one cannot reach a payment. A full refund brings no email, and a grace that it turns off ends without "closed".

**The texts**, for his veto: heading and subject are the same, then `Hi,`, the lines, one button `Open your profile`. Dates read `28 March 2027`, hours `28 March 2027, 14:05 Kyiv time`, amounts `1,200 UAH`.

| Email          | Subject                                  | Text                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| active         | Payment received: {product}              | We received your payment of {amount} for {product}. / renews: Your access lasts until {date}. It renews by itself, and the next charge is on {date}. / does not renew: Your access lasts until {date}. It does not renew by itself. / cancelled: Your access lasts until {date}. Your subscription stays cancelled, so there will be no further charge.                                                                                                                         |
| renewed        | Renewed: {product}                       | We charged {amount} to your card for {product}. / Your access now lasts until {date}. The next charge is on {date}. / cancelled: Your access now lasts until {date}. Your subscription stays cancelled, so there will be no further charge. / renewal off: Your access now lasts until {date}. There will be no further charge.                                                                                                                                                 |
| charge failed  | Payment failed: {product}                | We could not charge your card for {product}. Your access stays open for 48 hours until {hour}. We will try the same card once more after {hour}. To keep your access, open your profile and try the card again, or pay with a new one. / no card: We could not take the payment for {product}, because we have no card for it. Your access stays open for 48 hours until {hour}. To keep your access, open your profile and pay with a new card.                                |
| last day       | Your access is about to close: {product} | We tried your card again for {product}, and the payment did not go through. Your access closes on {hour}. We will not charge this card again on our own. To keep your access, open your profile and try the card again, or pay with a new one. / no attempt left: To keep your access, open your profile and pay with a new card. / no card: We still have no card for {product}. Your access closes on {hour}. To keep your access, open your profile and pay with a new card. |
| closed         | Your access is closed: {product}         | We did not receive the payment for {product}, so your access is closed. To come back, open your profile and buy it again. / cannot be bought: the first sentence only.                                                                                                                                                                                                                                                                                                          |
| canceled       | Cancelled: {product}                     | You cancelled {product}. There will be no further charge. Your access lasts until {date}. / in the grace: Your access ended when you cancelled.                                                                                                                                                                                                                                                                                                                                 |
| ends soon      | Ending on {date}: {product}              | Your access to {product} ends on {date}. It does not renew by itself. To continue, open your profile and pay for the next period.                                                                                                                                                                                                                                                                                                                                               |
| program closed | No more renewals: {product}              | {product} is no longer available to you, so your subscription will not renew. There will be no further charge. Your access lasts until {date}. / over: Your access has ended.                                                                                                                                                                                                                                                                                                   |

**What he has to know.** The emails name ways out that have no button until 2.3, so sales do not open before it. After a network failure in the middle of his attempt both ways to pay wait until the bank's answer is known, for a day at most, and the access stays open. A page paid after its hour, when the automatic repeat has paid too, buys the next period: money is never lost, but no order of steps rules that second payment out, because Monobank does not document how long such a page can be paid.

One text changed after the first review: "closed" for a product that cannot be bought ended with "It is not on sale now.", which is untrue for an athlete whom another subscription covers. The table above has the texts as they are sent.

## Built and reviewed, 2026-12-30

- **What stands.** Pull request [#528](https://github.com/maksim-pokhiliy/the-discipline-program/pull/528), branch `claude/project-thread-6xoe7v`, verified at `01554d1d`. The contract and the spec tests came before the code, and no code agent touched them.
- **The first review** found no double charge, no lost payment and no email sent twice. It found emails that tell yesterday as tomorrow when they are sent late, a malformed mail key that would burn every owed email in three hours, and a "last day" that could come a day early.
- **The second review**, by agents that had not seen the first, found that an own attempt without an answer moved the automatic repeat past the end of the grace, against D-31.1, and that a sixth confirmation page, just paid, could be missed. Both are repaired and have tests.
- **The planner's own check at `01554d1d`:** 5,960 api-server tests, 3,720 in the other projects, types, lint, boundaries, format, the build of every app, the migration on an empty database, and the checklist below, its nine local items, over HTTP and in a browser against the local Monobank and mailbox.
- **Left over:** SB-171 to SB-175.

## The handoff, 2026-12-30

Sent to him the same day with the checklist of `step-1.3b-hand-check.md` and a picture of the eight emails.

- [x] A purchase brings "Payment received"
- [x] A declined renewal brings "Payment failed" with the end of the grace and the hour of the repeat
- [x] Two own attempts declined: four and three left, the dates do not move, no email
- [x] A 3-D Secure page: asked for twice it is the same page, paid it renews
- [x] A 3-D Secure page left for an hour closes, and the next attempt goes through
- [x] A new card in the grace after a raise pays the old price
- [x] The repeat declined: "about to close", then one "closed"
- [x] A closed program: "No more renewals" and the renewal off, before the period ends
- [x] A cancel and a one-off purchase bring their emails
- [x] Test mode of Monobank: an own attempt charges the stored card

**His first pass, 2026-12-30.** The first two items passed: «все пункты до этого шага без вопросов - всё круто». Two things came of it:

- He wanted another sentence in "Payment failed": «здесь я бы написал "Your access stays open for 48 hours until 1 January 2027, 15:38 Kyiv time. [...]"». It is in the code and in the table above, in both variants of the email; #528 is verified at `d4a087ab` now. An email that goes out hours late after an outage of the mail service says "48 hours" as well; the hour beside it is right.
- The third item stopped him: the local bank declines one charge for each `bank "$NO"`, and the checklist said "the same again". His second attempt was paid, so the third was refused with `NOT_IN_GRACE`, as it should be. The checklist names the command before each attempt now.

**Passed, 2026-12-30.** He walked the rest the same day: «чек-лист прошёл, всё шикарно, можешь мержить и делать всё что нужно для закрытия шага, затем я готов читать контур следующего шага».

**The merge.** On that word #528 is merged as `0beadec5` (squash). `db-migrate` applied `20261229181203_storefront_billing_emails` to production a minute later (run 52807759409, green). No release: production does not run this code, and no payment variable is set there.
