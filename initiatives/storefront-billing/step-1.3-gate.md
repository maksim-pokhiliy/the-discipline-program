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

## Built and reviewed, 2026-12-29

- **What stands.** PR #521, branch `claude/billing-renewals`, verified at `6f50033c`. The contract and the spec tests came before the code, and no code agent touched them.
- **The first review** found no double charge in ordinary runs, but one record that Monobank always answered with an error stopped the charges of everybody. It also found invoice ids that a message told and we threw away, and a cancel after the grace that was lost.
- **The second review**, by agents that had not seen the first, found nothing critical or high. Its worst case: a message more than a day late told of a charge that was already given up, and a second charge followed. Closed, except where the second charge was already made.
- **The planner's own check at `6f50033c`:** 5,248 api-server tests and 3,762 in the other projects, types, lint, boundaries, format, the platform build, the migration on a filled database, and over HTTP against the local Monobank: buy, renew, decline, repeat, end of the grace, an archived program, a charge without an answer.
- **Left over:** SB-160 to SB-168. The email side and the athlete's own repeat are 1.3b.

## The handoff, 2026-12-29

First with the local Monobank, then in Monobank's test mode through the tunnel.

- [x] A renewal starts where the old period ended, and a second run charges nothing
- [x] A decline keeps the program open for 48 hours; a paid repeat makes the subscription active again
- [x] Two declines close the program at the end of the grace
- [x] An archived program is not charged
- [x] A charge that was taken without an answer is found, and nothing is charged twice
- [x] Test mode: a real charge of the stored card
- [x] Test mode: a refund told while the tunnel was down is found by the run

**Passed, 2026-12-29.** He walked every item, the two in Monobank's test mode included: «чек-листы прошёл, всё отработало чисто, мне добавить нечего».

**The merge.** Asked for the merge that applies the migration to production, he answered: «следующий шаг пока не начинай, просто закончи всё что нужно по этому шагу». #521 is merged as `ae82c432b` (squash); `db-migrate` applied `20261228150512_storefront_billing_renewals` to production the same minute (run 52565388340, green).

**The rules of D-29, points 4 to 7.** They were put to him again with the handoff.

- Point 6, a raised price: «это правило вредное для бизнеса. нужно продумать механизм», and «в этом шаге ничего не меняем, остается пока так». The mechanism was proposed to him the same day and he accepted it: D-30, step 3.1. Until then the code follows point 6.
- Point 7, a run that stood still for more than 48 hours: he did not understand it at first; it was explained to him, and he has not come back to it.
- Points 4 and 5: no objection and no word of confirmation. The code follows them.

**Not done here:** the release. For it: `CRON_SECRET` on the platform project before the deployment, then the log of the first hourly call; no rollback of the code after the first attempt to charge (`docs/DEPLOY.md`).
