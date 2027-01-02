# The subscription in the athlete's profile (2.3): the planner's reply

2 January 2027, for the designer. It answers `design-2.3-subscription-answer.md` after a reading of the three pages against the brief, the letters and the server as it is built.

**The structure and all your departures from the brief are accepted.** What is left is small: your six questions, a few strings and three states. Nobody has seen the frames in a browser yet, so please render every state at 390 px and on a desktop, in both languages, before you hand them back.

## Your six questions

1. **While the bank waits for a confirmation, may he pay with a new card or cancel? Yes, both. Please unlock them.** Two payments cannot happen: before the server opens a page for a new card, it takes the waiting page away at the bank. If the bank does not let it go, he reads your line "An earlier payment is still going through". A person who cannot reach his bank's app should not lose one of his 48 hours.

   The rule for the whole failed charge: **cancelling is locked only while a button he pressed is waiting.** The bank may stay silent for hours, so a lock in any other state could outlast the time he has.

   | State                                            | Pay with a new card           | Try this card again                              | Cancel |
   | ------------------------------------------------ | ----------------------------- | ------------------------------------------------ | ------ |
   | Charging the card, or opening a page             | Locked                        | Locked                                           | Locked |
   | The bank asks to confirm                         | Open                          | "Open the bank's page again" stands in its place | Open   |
   | No answer yet, or checking after monobank's page | Locked until the answer comes | Locked until the answer comes                    | Open   |

2. **Does a new card become the one for the next charges? Yes.** The hint under the button has to say so, because he agrees to it there. The new text is in the table below.
3. **Kyiv time with the label? Yes, as drawn.** A date without an hour is the day in Kyiv too. The bank's page is named with the same full moment, see the table.
4. **Does the site open in the same tab? Yes,** and so do monobank's page and the contact page. After the payment he comes back to the app in that tab, and a second tab would keep an old profile. An icon of an outside link promises a new tab, so please take it off these buttons.
5. **The workout's title on a closed program? No.** The name of the program is right. The owner's rule is that nothing of a paid program reaches the browser without an open access, and the server sends the program's name alone.
6. **A price on a closed card? No, leave it out as drawn.** The price stands in the dialog on the site.

## Corrections to the copy

| Where                                                               | Now                                                                          | Please change to (English)                                                                                       | Ukrainian                                                                                                | Why                                                                                                                         |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Hint under "Pay with a new card"                                    | A new card is paid on monobank's page. After the payment you come back here. | You pay on monobank's page and come back here. The next charges will be made from the new card.                  | Оплата буде на сторінці monobank, після неї ти повернешся сюди. Наступні списання будуть з нової картки. | Question 2                                                                                                                  |
| The bank asks to confirm                                            | The page works until {time}.                                                 | Confirm the payment on the bank's page. The page works until {moment}.                                           | Підтверди оплату на сторінці банку. Сторінка діє до {moment}.                                            | An hour without "Kyiv time" can be read as his own                                                                          |
| The closed program, he cancelled                                    | The subscription was cancelled, and the paid period ended on {date}.         | The subscription was cancelled, and your access ended on {date}.                                                 | Підписку було скасовано, доступ закінчився {date}.                                                       | After a cancel during a failed charge the period and the access end on different days. One date, the access, is always true |
| The closed program, the period ended                                | The paid period ended on {date}.                                             | The paid period is over, and your access ended on {date}.                                                        | Оплачений період завершився, доступ закінчився {date}.                                                   | The same                                                                                                                    |
| The dialog during a failed charge, line 2, while a payment is going | Nothing will be charged.                                                     | If the payment you started still goes through, you get the period you paid for, and it will not renew by itself. | Якщо розпочата оплата все ж пройде, ти отримаєш оплачений період, і автоматично він не продовжиться.     | New line for "the bank asks to confirm", "no answer yet" and "checking". In the other states your line stays                |
| The amount, a period of one                                         | {amount} кожні {period}                                                      | {amount} every {period}, as now: "every week", "every month"                                                     | {amount} кожен {period}: «кожен тиждень», «кожен місяць»                                                 | "Кожні" does not fit one week or one month. The words of the period come from code and are right in both languages          |

## Corrections to the frames

1. **An access that the coach gave and that has ended, while the program is on sale.** He has paid nothing, so "the paid period is over" and "Buy again" are both untrue. On the closed program and in the profile he reads only "Your access ended on {date}." / «Доступ закінчився {date}.», and the button in both places is "Renew access" / «Поновити доступ». Please add this state to the tweaks.
2. **Opening monobank's page.** "Pay with a new card" has no waiting state. Please add one: "Opening monobank's page…" / «Відкриваємо сторінку monobank…», the other actions locked. The same for "Open the bank's page again", whose line you already have.
3. **Three strings that stand in the table and in no frame:** the amount line when we have no card, the line after our own second try, and "Opening the bank's page…". Please give each a value of the state tweak, so that they are seen once in place.

When the hour of the bank's page is over, no new frame is needed: the card goes back to the first state of the failed charge, with one try fewer.

"Buy again" in the profile and "Renew access" on the closed program stay two names, since our letters say "open your profile and buy it again". Headings take their line heights from the theme, so 1.1 in the mockup needs no redrawing.

## What the build will find out for each line

The server of today does not know everything your frames say. It will learn these with the build, and nothing of yours has to be dropped: the hour of our own second try or that there will be none, who gave the access, a payment that is going on (after a reload too), and the amount of the next charge.

## The second version: accepted

2 January 2027. The designer sent the document again with every correction in it, and says that each state was rendered at 390 px and on a desktop in both languages. The planner compared the two versions string by string: all six corrected strings, the three missing frames, the access that the coach gave, the waiting state of monobank's page and the locks stand as asked, and no other string has changed. The frames themselves were not opened again; the step that builds them reads them.

**One call beyond the answers, accepted:** while the bank waits for a confirmation, "Open the bank's page again" is the filled button and "Pay with a new card" is outlined beside it. Confirming is the shortest way to keep the access, and the other way stays one press away.

Accepted as well, from the render: on a desktop "Cancel subscription" drops to a row of its own when the three buttons do not fit, a waiting button has a 12 px label, and the dialog is 580 px wide.

**For the build.** A departure from the theme's button size (12 px) goes through the theme or a shared prop, not through a style of this card alone.
