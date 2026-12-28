# Step 1.3 — gate record

**The step.** Renewals, in two deliveries: **1.3a** the money (charges, grace, expiry, reconciliation), **1.3b** the emails and the athlete's "try again" and "pay with a new card". Prompt of the first: `step-1.3a-prompt.md`. Mode full, calibre full, stock (a cloud container).

## His answers at the contour, 2026-12-28

Five questions, each with a recommendation.

1. **Split into 1.3a and 1.3b?** «если нужно делим». Split.
2. **One automatic repeat 24 hours after a decline?** «да».
3. **A product off sale goes on charging its subscribers?** He asked back: «а если тренер закрывает программу полностью?». The rule is D-29, points 3 to 5.
4. **The mode.** «полный».
5. **His check at the end of 1.3a.** «да». Locally: a renewal, a decline, the grace, the closing of access, a refund whose message was lost. The decline is simulated, because monobank's test mode declines no card.

He also asked why the run is hourly (it is a scheduled task; periods end at different times of the day) and «а если тренер повышает цену на программу?» (D-29, points 2 and 6).

**What goes out:** the push, the pull request, the docs (his standing word). **What waits for his word:** the merge of the code, which also applies the migration to production, and any release.

## The plan gate of 1.3a, 2026-12-28

Ratified: one branch, 15 tasks, one additive migration (an enum value and three nullable columns). What carries it:

- **A charge is a `Purchase` of a new kind**, so the webhook, the settlement and the refund find it as they find a purchase, and it stands in the way of a page while its outcome is unknown.
- **The reply to a charge is never applied.** It gives an invoice id, and the invoice is read through the same door as a message.
- **Only a refusal of the card opens the grace.** Our own faults, an outage of monobank and an unknown code keep the access and reach us as one error.
- **A charge without an answer is a question, not a second charge:** the status by the invoice id, or the statement by our reference; after 24 hours without a usable answer a person decides.
- **The run needs no monobank to end what is over.**

Ruled by the planner: the statement's "no" counts after 24 hours (SB-163); no limit in time on the access while the run stands still (SB-161); `DELETE wallet/card` is not called (SB-38 stays open); a shared bearer check in `packages/api-routes` (SB-162); one expected date of a 1.1a test follows R7.

The stages are run by the planner: an executor agent cannot start agents of its own in this environment.
