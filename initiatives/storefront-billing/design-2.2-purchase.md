# The Discipline Program: buying a program on the site

Design brief from the planner, 31 December 2026, updated 2 January 2027. What to draw: the purchase inside the program dialog, the page a buyer sees after paying, and a free program on its card. All of it is on the marketing site, in Ukrainian and in English.

If you have the version of 31 December, the last section lists what changed.

## Start here

Today a visitor opens a program card, reads the dialog and leaves a request in the lead form; the coach answers by hand. From now on he pays right there, without an account. The account appears by itself after the payment, and an email brings the link where he sets his password.

The owner ruled where this lives (2026-12-31): the site sells, in the dialog of the program card. There is no separate checkout page, and the product app gets no payment or confirmation screen.

The server side is built, so the states below are the answers it really gives. The site already speaks both languages on production, with the language switch in the header and the final fonts: Inter for text, Science Gothic at width 50 for headings.

| Where                                                                                       | What to take from it                                                                                                                                                      |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) (canvas)        | `Storefront UK`: the program dialog, the lead form with its sending, error and success states, the line "Оплачуючи, ти приймаєш публічну оферту". New frames go here too. |
| [The Discipline Program — Design System](https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) | Colors, type, spacing, fields, buttons, alerts.                                                                                                                           |
| [Athlete's Profile](https://claude.ai/artifact/9hwtmXmYdYXCQ7J6z8D16v)                      | `Level Switch Spec`: the full-width option rows with a radio. The app uses them already; they are a good start for the two ways to pay.                                   |
| The lead form on the live site, `/contact` and the program dialog                           | How a form of the site behaves now: the button is inactive until the fields are valid, a required field gets its own line under it, an error and a success are an alert.  |

## The path

1. Program card, then the program dialog: price, description, features. It exists; only what its button leads to changes.
2. The buyer chooses the way to pay, types his name and email, reads the offer line and presses the button.
3. He pays on monobank's page. It is monobank's own; nothing to draw. The card is typed only there. That page lives for one hour.
4. Monobank sends him back to our page after a successful and after a failed payment alike.
5. A new buyer reads there that the letter is on its way. A buyer who already had an account goes on to the app by himself, without stopping.

If the email already has an account, step 2 ends differently: the dialog says so and offers to sign in. He signs in on the app's ordinary sign-in page and lands on monobank's page at once. When there is nothing to pay, he comes back to the site instead, and the site tells him why.

A subscriber whose access has closed comes to this same dialog from the app, by a button there (brief 2.3). It needs no state of its own.

## Part 1. The purchase in the dialog

Your call: one dialog that grows, two steps inside one dialog, or a second dialog as the lead form is today. The site's dialog is up to 600 px wide; draw it at 390 px and on a desktop.

### What it holds

- The program's name, the price and the period, for example 1 500 ₴ / 4 тижні.
- **The way to pay**, two options at the same price:
  - auto-renewal: the card is saved and charged every period until he cancels;
  - one period: nothing is saved, the access ends by itself, a reminder comes 3 days before.
- **The consent to recurring charges** in plain words beside the first option: the amount, the date of the next charge, how to cancel. Monobank's page does not say that the card will be charged again, so this is the only place where the buyer learns it. It cannot be hidden in a tooltip or small print.
- Name and email, both required. By the email, a hint that the sign-in letter goes there: a typo is the most expensive mistake on this screen.
- The button, and under it the offer line that is already drawn. The line is absent while the offer has no text. The offer has a clause about personal data, so the dialog needs no second line about it.

Auto-renewal is chosen when the dialog opens (the owner, 2026-12-31). So the amount and the date of the next charge are in sight from the start, and the switch to one period is as easy to see as the choice itself.

Some programs are sold for one period only. Then there is no choice, only a sentence about when the access ends.

### States of the form

| State                          | What happens                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ready                          | Both ways to pay; the same with one way only                                                                                                                                                                                                                                                                                             |
| Field errors                   | An empty name or a name of signs alone, an empty or a malformed email. Each its own line                                                                                                                                                                                                                                                 |
| Opening the payment            | The button waits for monobank, which can take from a moment to tens of seconds. The fields are locked                                                                                                                                                                                                                                    |
| The email has an account       | "Sign in and pay" as the main action, "use another email" as the second. Say only that an account exists, nothing about its purchases                                                                                                                                                                                                    |
| The account has no password    | The email belongs to somebody who has not set his password yet, and this program cannot be sold to him now. No payment opens: the letter with the link to set a password is in this inbox. We send it again at most twice a day, so the words must be true when the last one is the earlier one. Nothing is said about earlier purchases |
| We cannot decide it by machine | Rare. Write to us, with a link to the contact page                                                                                                                                                                                                                                                                                       |
| Too many attempts              | Try again in a few minutes                                                                                                                                                                                                                                                                                                               |
| The program went off sale      | It happened while the dialog was open. A way to write to the coach                                                                                                                                                                                                                                                                       |
| Payments do not work           | Monobank or we are down. Try again, or write to the coach                                                                                                                                                                                                                                                                                |

### Back from the sign-in without a payment

After "Sign in and pay" the buyer may return to the programs page with a reason. Where it stands is your call: in the reopened dialog, or as a message on the page. For the last one we do not know the program, so it cannot be a dialog.

| Reason                          | What he reads                                                                                                                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The program is his already      | Paid until a date, or renewing by itself; the date may be missing. The action opens the app. This is the only place that speaks of his purchases, since he has just signed in |
| An earlier payment is going     | Try again in a few minutes. No second payment was started                                                                                                                     |
| The program is off sale         | As above, a way to write to the coach                                                                                                                                         |
| Payments do not work            | As above                                                                                                                                                                      |
| The link is not his or is stale | Neutral: this purchase cannot be opened under this account. Choose the program again                                                                                          |

A program without a price keeps today's lead form, and so does a free one.

## Part 2. The page after the payment

A page of the site, with its header and footer. It is opened by a personal link and nobody finds it from the menu. The language switch of the header works here too and keeps the buyer on this same page.

| State                          | What the buyer reads and can do                                                                                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checking                       | Monobank has not told us the result yet. The page updates by itself. After about a minute: it takes longer than usual, the letter will come as soon as the payment is confirmed, the page can be closed                                                                                  |
| Paid, a new buyer              | The payment is received: the program, the amount, the access until a date, the next charge or that there is none. **The letter went to this address**, shown in full and easy to check. "Fix the address", "send again", a hint to check spam. The link in the letter works for 72 hours |
| Paid, the dates are not known  | The same without the line about the access: the payment was added to a period that is already running, and the letter names the date                                                                                                                                                     |
| Paid, the address is not shown | The same without the address and its two actions: an administrator has changed it since. Write to us                                                                                                                                                                                     |
| Paid, he has an account        | A moment before the app opens by itself: the payment is received, we are opening the app. A button in case it does not                                                                                                                                                                   |
| Fixing the address             | One field and a button, with sending and error states. After it: the letter went to the new address, the old link no longer works                                                                                                                                                        |
| The address cannot be fixed    | Write to us, with a link to the contact page (the new address has an account of its own, for example). Or the password is already set: go to the sign-in page                                                                                                                            |
| Sending the letter again       | Sent. Or the limit is reached: three letters in 24 hours, try later or write to us. Or the password is already set: go to the sign-in page                                                                                                                                               |
| Not paid                       | The payment did not go through, or the money was returned. "Try again" opens the dialog with the way to pay, the name and the email filled in (without the name and the email for a buyer who has an account)                                                                            |
| The link is no longer valid    | Neutral, with no data of the purchase: the programs, the contact page, the sign-in. A buyer who opens an older page of his own purchase lands here too, so the words must not frighten him                                                                                               |

The first screen after paying has one job: he sees that the money arrived and that the address is right. Draw it first.

One fact belongs on that screen when he chose auto-renewal: without a password by the end of the paid period the subscription does not renew. The letter says it in these words: "Якщо до {date} пароля не буде, підписка не продовжиться."

## Part 3. A free program on its card

The coach is going to have a free trial: a program with a price of zero and a period of three days. Today its card and its dialog show a price of zero with the period, because the word "Free" stands only on a program without any price. Show how a free program with a period looks in both places, for example "Безкоштовно · 3 дні". Its button still leads to the lead form.

## Rules that already hold

- «Ти» in every line, buttons in the infinitive, as in your October tables.
- The offer line is `offerAcceptLabel`, word for word, and the whole line is the link.
- Prices and periods come from code per language; the amounts here are examples.
- Every string becomes a field with an English and a Ukrainian value, whole sentences, never pieces glued around a value.
- The words about a payment follow our letters, so that the screen and the letter say the same: «оплату отримано», «доступ відкрито до», «наступне списання», «встановити пароль». They are in `packages/email/src/words/uk.ts` and `en.ts`.
- Contrast and focus as in the design system. An error is read out by a screen reader and does not rest on color alone.

## What to hand over

1. The frames of the three parts on the canvas, desktop and 390 px, with a tweak for the state.
2. The copy table: string, English, Ukrainian. Every string of the tables above, the errors included.
3. A short note where you departed from this brief, and why.

## Not in this round

- The offer page, the product photo and the offer line in today's dialog: drawn in your second round, built in a step of their own.
- The emails, the sign-in and the set-password page: they already speak both languages.
- What monobank's page and its receipt say about the purchase: the planner writes it in both languages.
- The subscription in the athlete's profile and the closed program: brief 2.3, `design-2.3-subscription.md`.
- Programs sold as a bundle, and what is "already paid" inside one: with step 3.1.

## Changed since 31 December

- Three new states of the form: the account has no password, write to us, too many attempts.
- The ways back from the sign-in are a table of their own, with one new reason: the link is not his or is stale.
- The page after the payment: four new rows (the dates are not known, the address is not shown, he has an account, sending the letter again), the limits of the letter, a returned payment under "not paid", the language switch.
- Part 3, a free program on its card, is new.
- The owner's rulings, the path and the content of the dialog are as they were.
