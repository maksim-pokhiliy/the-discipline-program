# The Discipline Program: buying a program on the site

Design brief, 31 December 2026, from the planner. Two things to draw: the purchase inside the program dialog, and the page a buyer sees after paying. Both are on the marketing site, in Ukrainian and in English.

## Start here

Today a visitor opens a program card, reads the dialog and leaves a request in the lead form; the coach answers by hand. From now on he pays right there, without an account. The account appears by itself after the payment, and an email brings the link where he sets his password.

The owner ruled where this lives (2026-12-31): the site sells, in the dialog of the program card. There is no separate checkout page, and the product app gets no payment or confirmation screen.

| Artifact                                                                                    | What to take from it                                                                                                                                                      |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) (canvas)        | `Storefront UK`: the program dialog, the lead form with its sending, error and success states, the line "Оплачуючи, ти приймаєш публічну оферту". New frames go here too. |
| [The Discipline Program — Design System](https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) | Colors, type, spacing, fields, buttons, alerts.                                                                                                                           |

## The path

1. Program card, then the program dialog: price, description, features. It exists; only what its button leads to changes.
2. The buyer chooses the way to pay, types his name and email, reads the offer line and presses the button.
3. He pays on monobank's page. It is monobank's own; nothing to draw. The card is typed only there.
4. Monobank sends him back to our page after a successful and after a failed payment alike.
5. A new buyer reads there that the letter is on its way. A buyer who already had an account goes on to the app by himself, without stopping.

If the email already has an account, step 2 ends differently: the dialog says so and offers to sign in. He signs in on the app's ordinary sign-in page and lands on monobank's page at once.

## Part 1. The purchase in the dialog

Your call: one dialog that grows, two steps inside one dialog, or a second dialog as the lead form is today. The site's dialog is up to 600 px wide; draw it at 390 px and on a desktop.

### What it holds

- The program's name, the price and the period, for example 1 500 ₴ / 4 тижні.
- **The way to pay**, two options at the same price:
  - auto-renewal: the card is saved and charged every period until he cancels;
  - one period: nothing is saved, the access ends by itself, a reminder comes 3 days before.
- **The consent to recurring charges** in plain words beside the first option: the amount, the date of the next charge, how to cancel. Monobank's page does not say that the card will be charged again, so this is the only place where the buyer learns it. It cannot be hidden in a tooltip or small print.
- Name and email, both required. By the email, a hint that the sign-in letter goes there: a typo is the most expensive mistake on this screen.
- The button, and under it the offer line that is already drawn. The line is absent while the offer has no text.

Auto-renewal is chosen when the dialog opens (the owner, 2026-12-31). So the amount and the date of the next charge are in sight from the start, and the switch to one period is as easy to see as the choice itself.

Some programs are sold for one period only. Then there is no choice, only a sentence about when the access ends.

### States

| State                                 | What happens                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ready                                 | Both ways to pay; the same with one way only                                                                                                                                    |
| Field errors                          | An empty name, an empty or a malformed email                                                                                                                                    |
| Opening the payment                   | The button waits for monobank, which can take from a moment to tens of seconds. The fields are locked                                                                           |
| The email has an account              | "Sign in and pay" as the main action, "use another email" as the second. Say only that an account exists, nothing about its purchases                                           |
| He signed in, and the program is paid | He is back in the dialog: this program is already his, until the date or renewing by itself. The action opens the app. Shown only after a sign-in, since it speaks of purchases |
| An earlier payment is still going     | Try again in a few minutes. No second payment is started                                                                                                                        |
| The program went off sale             | It happened while the dialog was open. A way to write to the coach                                                                                                              |
| Payments do not work                  | Monobank or we are down. Try again, or write to the coach                                                                                                                       |

A program without a price, and a free one, keep today's lead form.

## Part 2. The page after the payment

A page of the site, with its header and footer. It is opened by a personal link and nobody finds it from the menu.

| State                       | What the buyer reads and can do                                                                                                                                                                                                               |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checking                    | Monobank has not told us the result yet. The page updates by itself. After about a minute: it takes longer than usual, the letter will come as soon as the payment is confirmed, the page can be closed                                       |
| Paid, a new buyer           | The payment is received: the program, the amount, the access until a date, the next charge or that there is none. **The letter went to this address**, shown in full and easy to check. "Fix the address", "send again", a hint to check spam |
| Fixing the address          | One field and a button, with sending and error states. After it: the letter went to the new address, the old link no longer works                                                                                                             |
| The address cannot be fixed | The new address already has an account, or the limit of attempts is reached: write to us, with a link to the contact page. The password is already set: go to the sign-in page                                                                |
| Not paid                    | The payment did not go through. "Try again" returns him to the dialog with the way to pay, the name and the email filled in                                                                                                                   |
| The link is no longer valid | Neutral, with no data of the purchase: the programs, the contact page, the sign-in                                                                                                                                                            |

The first screen after paying has one job: he sees that the money arrived and that the address is right. Draw it first.

## Rules that already hold

- «Ти» in every line, buttons in the infinitive, as in your October tables.
- The offer line is `offerAcceptLabel`, word for word, and the whole line is the link.
- Prices and periods come from code per language; the amounts here are examples.
- Every string becomes a field with an English and a Ukrainian value, whole sentences, never pieces glued around a value.
- Contrast and focus as in the design system. An error is read out by a screen reader and does not rest on color alone.

## What to hand over

1. The frames of both parts on the canvas, desktop and 390 px, with a tweak for the state.
2. The copy table: string, English, Ukrainian. Every string of both tables above, the errors included.
3. A short note where you departed from this brief, and why.

## Not in this round

- The app's sign-in and set-password pages get Ukrainian words and keep their look; the planner writes the words.
- The emails.
- The subscription card in the athlete's profile and the pay button of a closed program: a brief of their own, before step 2.3.
- Programs sold as a bundle, and what is "already paid" inside one: with step 3.1.
