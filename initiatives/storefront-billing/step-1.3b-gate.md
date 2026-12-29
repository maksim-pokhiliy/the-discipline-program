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
