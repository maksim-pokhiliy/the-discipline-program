# The Discipline Program: the subscription in the athlete's profile and the closed program

Design brief from the planner, 2 January 2027. What to draw: the subscription in the athlete's profile, the screen of a program whose access has closed, and a line on the timetable while a payment is overdue. All of it is in the product app, on a phone first.

## Start here

An athlete buys a program on the site (brief 2.2, `design-2.2-purchase.md`). In the app he trains. About money the app knows two things only: whether the access is open, and the subscription, which he looks at and cancels in his profile. It does not sell.

Today the profile says nothing about a subscription. A closed program shows a lock and the words "Subscription inactive. Access to this program is paused. Your profile and records are still available.", with no reason and no button. The owner's reaction when he met it: «"доступ на паузе" - ок, и что дальше?» This brief answers that question.

| Where                                                                                       | What to take from it                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Athlete's Profile](https://claude.ai/artifact/9hwtmXmYdYXCQ7J6z8D16v)                      | `Athlete Profile v2`: the page as it is built, one column, cards on the dark paper. There is nothing about a subscription in it. New frames go here.                                    |
| [Athlete's Plan](https://claude.ai/artifact/6u5gSbEkBvCJ6SzEtULg95)                         | The timetable, where the closed program and the line about an overdue payment stand.                                                                                                    |
| [Athlete's Workout](https://claude.ai/artifact/HTjHVGAgGfrdFVnHeu1VNv)                      | The workout screen, where the closed program stands too.                                                                                                                                |
| [Platform consistency](https://claude.ai/artifact/1WvzMrYuvCYfmzJRWxFPwt)                   | The shared rules of the app's screens.                                                                                                                                                  |
| [The Discipline Program — Design System](https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) | Colors, type, spacing, buttons, alerts. The fonts are final since December: Inter for text, Science Gothic at width 50 for headings. The older prototypes of the app still show Barlow. |

In the repository: `apps/platform/src/modules/athlete-profile/` is the profile, `apps/platform/src/lib/components/subscription-wall.tsx` is the closed program.

## How a subscription lives

- A period is usually 4 weeks. Each program has a subscription of its own, and an athlete may have any number of them.
- **Auto-renewal:** the saved card is charged at the end of each period, until he cancels.
- **One period:** nothing is charged again. The access ends by itself, and a letter comes 3 days before.
- **A failed charge** opens 48 hours in which the access stays open. After 24 hours we try the card once more by ourselves. He can try the same card himself, five times at most, or pay with a new card. If nothing works, the access closes.
- **Cancelling:** the access stays until the end of the paid period. Nothing is charged any more, and nothing is refunded. There is no pause and no way to undo it: coming back is a new payment. During the 48 hours of a failed charge, cancelling closes the access at once.
- A closed program loses nothing: his records, his profile and his place in the program wait for him.

Most athletes today have no subscription at all: the coach added them by hand, and that access has no end.

## Part 1. The subscription in the profile

Your call: one card with rows, or a card for each program; and where on the page it stands. The planner's lean: a card for each program, right under the identity card, an overdue one first, closed ones last. An athlete without any subscription sees no section at all.

### States of one subscription

| State                  | What he reads                                                                                             | What he can do                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Renews by itself       | The program, the amount and the period, the date of the next charge                                       | Cancel                                                                                            |
| One period             | The access is open until a date and does not renew                                                        | Pay for the next period. It is added to the end of the current one, so paying early loses nothing |
| Cancelled, still open  | Cancelled; the access is open until a date; no more charges                                               | Pay for the next period, the same                                                                 |
| **The charge failed**  | The payment did not go through; the access is open until a date and an hour; the amount                   | **Pay with a new card** · try this card again · cancel                                            |
| Closed                 | The access ended on a date, and why: he cancelled it, the payment did not go through, or the period ended | Buy again                                                                                         |
| Open, nothing to buy   | The access is open until a date. The coach gave it, or the program is off sale                            | Nothing. Write to the coach                                                                       |
| Closed, nothing to buy | The access ended on a date, and the program cannot be bought now                                          | Write to the coach                                                                                |

"Pay for the next period" and "buy again" open the program's dialog on the site, where he chooses the way to pay and agrees to the charges. "Pay with a new card" opens monobank's page at once, and monobank brings him back to this profile.

We do not know the card's number, not even its last digits, so the screen cannot show it.

### The failed charge, step by step

This is the screen that earns or loses a subscriber. Draw it first.

| Step                      | What happens                                                                                                                              |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Ready                     | The two ways out, the new card as the main one. How many tries of this card are left: say it always or only near the end, your call       |
| Charging                  | The button waits for the bank, from a moment to tens of seconds. The other actions are locked                                             |
| Paid                      | The access is open until the new date. The card of the subscription goes back to "renews by itself"                                       |
| Declined                  | The bank declined the card. Try later, or pay with a new one. The tries left                                                              |
| The bank asks to confirm  | The bank's page opens in this window and lives for one hour. If he comes back without confirming, he can open it again                    |
| No answer yet             | The bank has not answered. The result will appear here by itself; no second payment is needed                                             |
| No tries left, or no card | Only the new card remains. Both cases look the same to him                                                                                |
| Back from monobank        | We are checking the payment; the card updates by itself. It ends as "paid", or as it was before with the words that nothing was paid      |
| The program is gone       | The program was closed for good while the payment was overdue. Nothing can be paid; the access ends at the named hour; write to the coach |

### Cancelling

A dialog asks once more. It names the program, the date until which the access stays, that nothing will be charged and nothing is refunded, and that coming back is a new payment. In the failed charge it says something else: the access closes now.

Name the two buttons so that they cannot be confused. A dialog about cancelling must not have a button that says just "Cancel". Show the waiting state, the error state, and the card after it.

### Around the cards

- Loading, and "we couldn't load your subscription, try again" for this section alone. The rest of the profile still works.
- Payments do not work right now: try again later.
- An earlier payment is still going: wait a few minutes.

## Part 2. The closed program

The same content in two places. On the timetable it stands in place of the weeks and the days, under the program's title; the switch between programs stays, because another program may be open. On a link to one workout it takes the whole screen, with the title and the way back.

| Variant                              | What he reads                                                | The button                                        |
| ------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------- |
| He cancelled, and the period is over | The reason and the date                                      | Renew the access: opens the program on the site   |
| The payment did not go through       | The reason and the date                                      | The same                                          |
| The period ended                     | The reason and the date                                      | The same                                          |
| There is nothing to buy              | The access ended on a date; the program cannot be bought now | Write to the coach: opens the site's contact page |

Keep the thought that is there now: the profile and the records are still available. A second, quieter link to the profile is welcome.

The reason should not accuse: he may have cancelled on purpose, and a card may fail for any cause.

## Part 3. The timetable while a payment is overdue

The profile is a page an athlete seldom opens, and he has 48 hours. So the timetable of this program carries a line while the charge is overdue: the payment did not go through, the access is open until this hour, and the way to the profile. It does not cover the day's workout and cannot be closed for good.

## Rules

- **Every string in English and in Ukrainian**, whole sentences, «ти», buttons in the infinitive. The athlete's side of the app speaks English today, and its other words stay so for now, so draw the frames in English, with a tweak for Ukrainian on the longest states.
- The words follow our letters, because a letter brings him to this screen. The letters say «підписку скасовано», «доступ відкрито до», «оплата не пройшла», «оплати новою карткою», «спробуй цю картку ще раз», «відкрий профіль». They are in `packages/email/src/words/uk.ts` and `en.ts`.
- Dates are in the reader's language. In the failed charge the hour matters, so it is shown with the date.
- Amounts come from code; those on the frames are examples.
- Draw at 390 px and on a desktop. Contrast, focus and target sizes as in the platform rules. A status is never told by color alone.

## What to hand over

1. The frames of the three parts, 390 px and desktop, with a tweak for the state.
2. The copy table: string, English, Ukrainian. Every string of the tables above, the dialog and the errors included.
3. A short note where you departed from this brief, and why.

## Not in this round

- The purchase itself and the page after it: brief 2.2.
- A history of payments and receipts: monobank sends the receipt, and the letter names the amount.
- The coach's and the admin's screens about subscriptions: steps 3.1 and 3.2, each with a brief of its own.
- The iPhone app: it shows a text in place of the workout and stays as it is.
