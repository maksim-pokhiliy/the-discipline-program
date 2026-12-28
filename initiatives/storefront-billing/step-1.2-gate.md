# Step 1.2 — gate record

**The step.** The webhook and applying a payment. Prompt: `step-1.2-prompt.md`. Mode full, calibre full, stock (a cloud container), an overnight run. Branch `claude/billing-webhook`, cut from `claude/project-thread-toko2f` (#512, not merged yet); its pull request stands on that branch and moves to `main` once #512 is merged.

## His answers at the contour, 2026-12-28

He asked for the next step in the same session, on top of #512 if needed, and for the starting questions at once, so that he can answer and go to sleep. Five questions went out, each with a recommendation. His answer to all five: «Согласен».

1. **Money that arrives at an awkward moment** (after a cancel, on an old page, twice, late). Agreed: whoever paid gets the period. It is added to the end of the current one, or runs from the day of the payment when access is already closed. If he cancelled after this payment, he gets the period and auto-renewal stays off.
2. **A refund made in monobank's cabinet.** Agreed: a full one takes the paid period back at once and turns auto-renewal off. A partial one is only recorded.
3. **A repeat purchase of a personal program (`COPY`).** Agreed: his earlier copy comes back with its history, and the coach goes on in it. The known price: a program of N weeks that was finished gets no new weeks until the coach adds them.
4. **The mode.** Full, with two independent reviews.
5. **His check at the end.** Yes: through the tunnel he pays with a test card and sees the program open, then cancels the subscription and makes a refund.

**What goes out:** the push, the pull request, the docs. **What does not:** no merge of code and nothing on production. Small calls are the planner's and are listed for him in the morning. Two were named to him: a month from 31 January ends on the last day of February, and dates are counted in Kyiv time.

**Moved out of the step:** a purchase without an account goes to 2.1, since today only a signed-in athlete can start one.

## The plan gate, 2026-12-28

The design and the plan are ratified: one pull request, 15 tasks, one additive migration (four nullable columns, two indexes, two foreign keys). What carries it:

- **The webhook is a doorbell.** Its signature proves that monobank wrote it, not that the invoice is ours, so every payment and refund is confirmed by a status read with our own token.
- **Two transactions:** the money first, the program second. A failure of the second never loses the first.
- **The next start is the second door.** What a lost message left behind is finished by the athlete's next priced purchase.
- **A cancel is judged by the instant of the payment**, not by the instant its message arrives.

## Ruled by the planner, open to his veto

1. A full refund turns auto-renewal off whichever payment it returns, one of a double payment or of a period long over included.
2. A refund of a month that is used up takes no days back.
3. An athlete the coach enrolled by hand, who then buys, moves to paid access: it ends with the payment, and a refund closes it.
4. A month from 31 January ends on 28 February and then stays on the 28th.
5. A personal copy starts on the Monday of the week of the payment, a mid-week purchase too.
6. A returning athlete gets his earlier copy with its old dates; an archived one becomes active again.
7. The coach's pause survives an extension and ends with a new purchase after access was closed. A free product also ends it when it is the athlete's first purchase of that product.
8. A free product is granted once, and never to someone who already had the product.
9. While the program of a payment is not delivered, no second payment for that product is offered.

## Built and reviewed, 2026-12-28

- **What stands.** PR #515, branch `claude/billing-webhook`, verified at `1f7b5a28`, on top of #512. The contract and the spec tests came before the code, and no code agent touched them.
- **The first review** found the money right and the second door weak: one purchase that always fails hid every later one, a paid page was forgotten when its product had left the sale, a refund told ahead of the status read was lost, and a card that a cancel had removed could come back. Ten rulings, R-6 to R-15.
- **The second review**, by agents that had not seen the first, found no serious fault. About 4,400 random schedules kept every rule of money and access. It bounded the waits for a lock, let no page hide another one that is paid, and gave the deleted buyer a rule. Nine rulings, R-16 to R-24.
- **The planner's own check at `1f7b5a28`:** 4,344 api-server tests and 4,758 in the other projects, types, lint, boundaries, format, the platform build without the billing variables with and without a Sentry DSN, the migration on an empty and on a filled database without drift, and the path below against a built server with a stub in place of monobank: pay, repeat, cancel, extend with a lost message, refund, a personal copy, a free product.
- **Left over:** SB-151 to SB-157, and SB-142, SB-143 and SB-145.

## The handoff, 2026-12-28

Through the tunnel, with his test token in his local file; the runbook is `docs/runbooks/local-stack.md`, "Checking a payment end to end".

- [x] A purchase paid with a test card opens the group program on the timetable
- [x] The personal program opens as a copy whose first week is this week
- [x] With the server stopped during a payment, the next purchase answers `PAYMENT_PROCESSING` once and the program is there
- [x] A cancel keeps access open to the end of the period
- [x] A full refund takes the period back; the payload of its message is kept for comparison
- [x] The free product opens at once, and a second time it is refused

**Passed, 2026-12-28.** He walked the combined check of #512 and #515 on `claude/billing-webhook` with real test invoices. Two things came up, neither in the code:

- `GET subscriptions` answered 500 on a row left by an older hand check, whose id (`handcheck-two-closed`) is not a cuid. The application creates no such id.
- The first refund never reached the ledger, most likely with the tunnel down, and nothing picked it up, as SB-152 says. The second, with the tunnel up, was recorded within a minute: a `REFUND` row, the period back from 22 March to 22 February.

The refund message is what the code expects: `status: "reversed"`, `finalAmount: 0`, `cancelList` with one item of `status: "success"` and the full `amount`; no `walletData`. The adapter reads it as a full refund of 100. A `processing` message comes before it and moves nothing.
