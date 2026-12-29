# Design for 3.1: raising a price for present subscribers, and SB-164

> **Status: RATIFIED by the owner on 2026-12-29 as D-30**, which amends D-29.6. The smaller details below (nothing selected in advance, no exceptions for single athletes, the wording of texts) are the planner's and may change in the spec. Step 1.3a (PR #521) does not change. No code is written yet.

## What the owner said

2026-12-29, about "a new price reaches new buyers only" (D-29.6):

- The rule is harmful to the business if it is permanent. The mechanism has to be thought through and agreed on.
- His three options: the coach decides for his own athletes; the raise reaches everybody at once; a switch near the price in the admin ("new buyers only or everybody"), with an email to the athletes it touches. He is not sure that the price field is the right place for it.
- Step 1.3a stays as it is for now.
- SB-164 goes together with this item.

The planner proposed the mechanism below the same day, and he accepted it: «подходит».

## How it works today

- A renewal charges the terms of the athlete's latest paid auto-renewing purchase, not the price row (`findSoldTerms` in `renewal-reads.ts`, on `claude/billing-renewals`). A new price therefore never reaches a present subscriber.
- The admin overwrites the active `Price` row in place (`writeProductPrice` in `endpoints/cms/product/price.ts`), so the old price survives only on the purchases. SB-16 already asks for a new row.
- Renewals are our own charges on a stored card (D-3), so monobank does not stop us from charging another amount.
- `HEAD_COACH` can sign in to the admin, so "the coach decides" and "a switch in the admin" are one option.

## The mechanism

1. **A dialog on save, not a checkbox by the field.** It opens when the price of a product with auto-renewing subscribers is raised. A checkbox is easy to miss, and this choice changes charges on real cards.

   ```
   Price: 1200 → 1500 UAH. 14 athletes renew at the old price.
   ( ) New buyers only
   ( ) Everybody: present subscribers get an email, and the new price
       applies from their first charge after 28 January
   ```

   Nothing is selected in advance.

2. **The choice can be made later.** After "new buyers only" a line stays under the price: "14 athletes pay 1200 UAH · Move them". It opens the same dialog.
3. **At least 30 days of notice.** The email names the old price, the new price, the date and the way to cancel. An athlete who does nothing accepts. The new amount applies from the first charge on or after the date, so a paid period is never repriced.
4. **A lower price reaches everybody** from the next charge.
5. **No exceptions for single athletes** in the first version.
6. **Who is not moved, because there is nothing to move:** a one-off buyer and an athlete who comes back after the end pay the price on sale.

Left for the spec: a second raise while the first is still announced, a change of the period together with the price, and an email that could not be delivered.

## What has to change around it

- **The offer text, before the first sale.** `offer-terms-template.md` section 4 says "The price of an active automatic renewal does not change: a new price applies only to new payments." With this text, moving present subscribers breaks the contract. The text on production belongs to the coach and may differ, so read it there. Suggested wording: "The Seller may change the price of an active automatic renewal. The Buyer is told by email at least 30 days before the first charge at the new price and can cancel the renewal before it." The Ukrainian text changes with it.
- **The law.** Article 18 of the Ukrainian consumer protection law lists as unfair a term that lets the seller raise the price without the consumer's right to end the contract (<https://protocol.ua/ua/pro_zahist_prav_spogivachiv_stattya_18/>, read through a summary, not checked against the text in force). A lawyer should see the wording. The 30 days are our choice: no exact term was found in the public Visa and Mastercard pages that were read, and the full scheme rules were not read.
- **1.3b, "pay with a new card".** A `PAY_NOW` purchase in the grace days takes its amount from the price on sale (`decideSale` in `purchase-claim.ts`). After a raise, an athlete whose card was declined would pay the new price with no notice. Until his move date he should pay his own terms. This part belongs to 1.3b, not 3.1.

## SB-164: an athlete puts off the charge with an open payment page

**Today.** A renewal that finds an open payment page of the same product or of one that shares a program waits 30 minutes and is tried again by a later run (`claimInTx` in `renewal-claim.ts`). The subscription stays `ACTIVE`, access stays open, and a page lives for one hour. Opening a new page every hour puts the charge off for ever.

**The rule.**

- The renewal waits only for a page opened before the period ended, so for one hour of page life at most.
- After the period has ended and until the charge was attempted, no new page of a product that shares a program is opened. The athlete reads "We are renewing your subscription, try again later".
- After the attempt nothing is held: a paid renewal starts a new period, and a declined one moves to `PAST_DUE`, whose grace ends by itself. "Pay with a new card" in the grace days stays possible.

Left for the spec: a charge without a clear answer from monobank is held for a day or longer, and the refusal must not lock the athlete out for that whole time.

## When

The dialog, the emails and SB-164 in 3.1; the price of a payment in the grace days in 1.3b; the offer text before the first sale. All of them come before 4.2, so SB-164 keeps its deadline.
