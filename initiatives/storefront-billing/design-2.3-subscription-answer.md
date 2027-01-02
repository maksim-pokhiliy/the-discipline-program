# Subscription in the athlete’s profile: copy and notes (2.3)

Jan 2, 2027. The designer's answer to `design-2.3-subscription.md`. The planner's reply is `design-2.3-subscription-review.md`.

## Where the frames are

The frames are three new pages, one in each existing mockup. Nothing that was there before is changed. Each page shows 390 px and desktop side by side and has tweaks for the state and for the language (English, Українська).

| Part of the brief                                                                  | Page                                                                                                                         | Tweaks                                                                                                                                         |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The subscription in the profile                                                 | [Profile Subscription](https://claude.ai/artifact/9hwtmXmYdYXCQ7J6z8D16v#page-Profile-Subscription) in Athlete’s Profile     | State (24 values, the failed charge step by step among them), Cancelling (the dialog: asking, waiting, error), Three programs or one, Language |
| 2. The closed program on the timetable, and 3. the line while a payment is overdue | [Plan Access States](https://claude.ai/artifact/6u5gSbEkBvCJ6SzEtULg95#page-Plan-Access-States) in Athlete’s Plan            | State (four closed variants and Payment overdue), Language                                                                                     |
| 2. The closed program on a link to one workout                                     | [Workout Closed Program](https://claude.ai/artifact/HTjHVGAgGfrdFVnHeu1VNv#page-Workout-Closed-Program) in Athlete’s Workout | State (four closed variants), Language                                                                                                         |

The profile page also works as a prototype. Try this card again waits and then is declined, with one try fewer each time. Pay with a new card goes through checking to paid. Cancel subscription opens the dialog, and confirming changes the card.

The new pages use the final fonts, Inter and Science Gothic at width 50. The older pages beside them still show Barlow.

Every string of the frames, in both languages, is also in the project files as `step-2.3/copy.json`, generated from the same source as the frames.

## Where the design departs from the brief

The structure follows the planner’s lean: a card for each program, right under the identity card, an overdue one first, closed ones last, and no section at all without a subscription. The departures are in the details.

| What                            | In the frames                                                                                                                                                                                                                 | Why                                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Colour of a failed charge       | Yellow (warning), with an icon and words. Red is kept for our own failures: the section did not load, cancelling failed, payments do not work                                                                                 | The brief asks not to accuse. A card can fail for any cause, and red reads as his mistake                                 |
| Weight of the buttons           | Only Pay with a new card is a filled orange button. Pay for the next period and Buy again are outlined. Cancel subscription is a quiet text button, and it turns red only inside the dialog                                   | The screen has one job, to keep a subscriber in the 48 hours. Nothing else competes with that button                      |
| Tries left                      | Shown after every declined try. Before the first try it shows only when 2 or fewer remain                                                                                                                                     | Five tries on a fresh card is noise. After a decline it is the fact he needs                                              |
| The hour                        | Written as in the letters, 4 January, 14:30 Kyiv time, not in the time of the device                                                                                                                                          | The letter brings him to this screen, and both must name the same hour                                                    |
| The bank asks to confirm        | The frame is the state after he comes back without confirming, because the bank’s page opens by itself. While the confirmation is open, the other ways to pay and cancelling are locked                                       | Two payments at once is the worst outcome here. See the open questions                                                    |
| Back from monobank              | The brief’s words are that the card updates by itself. The frame says the result will appear here by itself                                                                                                                   | On this screen card means the bank card everywhere else                                                                   |
| Ukrainian past tense            | Impersonal: Підписку було скасовано, not ти скасував                                                                                                                                                                          | The verb would need a gender, and the letters already speak this way                                                      |
| The line on the timetable       | Pinned under the app header, outside the scrolling area. No close button                                                                                                                                                      | The timetable scrolls to today by itself, so a line inside it would leave the screen. Pinned, it never covers the workout |
| The program switch              | The closed or overdue program carries an icon on its chip, and on a desktop a status line in the plan list                                                                                                                    | The brief keeps the switch. Without a mark he learns that a program is closed only after opening it                       |
| Desktop timetable, closed       | The Plan weeks column on the right is hidden                                                                                                                                                                                  | There are no weeks to move between                                                                                        |
| The program is gone             | No Cancel subscription button                                                                                                                                                                                                 | Cancelling during a failed charge closes the access at once, and nothing can be paid anyway                               |
| Open, nothing to buy            | Write to the coach is a quiet link, not a button                                                                                                                                                                              | The brief says he can do nothing here. The link is the way out, not an action to push                                     |
| The dialog                      | Keep subscription stands first and takes the focus when the dialog opens. The other button is Cancel subscription, or Cancel and close access during a failed charge                                                          | A dialog about cancelling with a button Cancel is the trap the brief names                                                |
| Strings the brief does not list | A hint under the buttons that a new card is paid on monobank’s page and he comes back. Opening the bank’s page. A line of confirmation right after cancelling. A variant of the amount line for a subscription without a card | Each answers a question the screen would otherwise leave open                                                             |

## Open questions for the planner

The frames take one answer to each of these. If the product answers differently, the frame changes in one place.

- [ ] While the bank waits for a confirmation, for up to one hour, may he pay with a new card or cancel? The frames lock both.
- [ ] Does a payment with a new card make that card the one for the next charges? If it does, the hint under the button should say so. The frames do not say it.
- [ ] Is the hour shown in Kyiv time with the label, as in the letters? The frames do it so.
- [ ] Do Pay for the next period, Buy again and Renew access open the site in the same tab? The frames show the icon of an outside link and promise nothing.
- [ ] On a link to one workout the frame names the program, not the workout. Is the workout’s title allowed on a closed program?
- [ ] A closed card shows no price, because the price lives on the site and may have changed. Say if it should show the last paid amount.

## Copy table

The table holds 95 strings in English and Ukrainian, in «ти», with buttons in the infinitive. The words follow the letters in `packages/email/src/words`. Names in braces come from code: `{program}`, `{amount}`, `{period}`, `{date}`, `{moment}` (a date with the hour, as in the letters), `{time}`, `{count}`. The app’s other words, such as Plan, Records and Profile, stay in English for now.

Two strings have no frame of their own and are here for the build: the amount line for a subscription without a card, and the line after our own second try.

### Profile: the section

| String            | English                                             | Ukrainian                                   |
| ----------------- | --------------------------------------------------- | ------------------------------------------- |
| Section heading   | Subscriptions                                       | Підписки                                    |
| Under the heading | Your access to the programs and the charges for it. | Твій доступ до програм і списання за нього. |

### Profile: the status of a subscription

| String                | English              | Ukrainian          |
| --------------------- | -------------------- | ------------------ |
| Renews by itself      | Renews by itself     | Автопродовження    |
| One period            | One period           | Один період        |
| Cancelled, still open | Cancelled            | Скасовано          |
| The charge failed     | Payment failed       | Оплата не пройшла  |
| Back from monobank    | Checking the payment | Перевіряємо оплату |
| Closed                | Access closed        | Доступ закрито     |
| Open, nothing to buy  | Access open          | Доступ відкрито    |

### Profile: the amount and the period

| String                         | English                 | Ukrainian               |
| ------------------------------ | ----------------------- | ----------------------- |
| Renews by itself               | {amount} every {period} | {amount} кожні {period} |
| Every other state with a price | {amount} for {period}   | {amount} за {period}    |
| Example of a period            | 4 weeks                 | 4 тижні                 |

### Profile: renews by itself

| String                      | English                                                | Ukrainian                                                         |
| --------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| The date of the next charge | It renews by itself, and the next charge is on {date}. | Підписка продовжиться автоматично, наступне списання буде {date}. |

### Profile: one period

| String                          | English                                                                               | Ukrainian                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Open until a date               | Your access lasts until {date}.                                                       | Доступ відкрито до {date}.                                                     |
| Does not renew                  | It does not renew by itself.                                                          | Автоматично доступ не продовжиться.                                            |
| Under “Pay for the next period” | The new period is added to the end of the current one, so paying early loses nothing. | Новий період додасться до кінця поточного, тож рання оплата нічого не забирає. |

### Profile: cancelled, still open

| String                              | English                              | Ukrainian                   |
| ----------------------------------- | ------------------------------------ | --------------------------- |
| First line                          | The subscription is cancelled.       | Підписку скасовано.         |
| No more charges                     | There will be no further charge.     | Списань більше не буде.     |
| Confirmation right after cancelling | Done. The subscription is cancelled. | Готово. Підписку скасовано. |

### Profile: the charge failed

| String                                    | English                                                                      | Ukrainian                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Alert title                               | The payment did not go through                                               | Оплата не пройшла                                                              |
| The amount                                | We could not charge {amount} to your card.                                   | Не вдалося списати з картки {amount}.                                          |
| The amount, when we have no card          | We could not take {amount}, because we have no card for this subscription.   | Ми не змогли отримати {amount}, бо не маємо збереженої картки.                 |
| The deadline, with the hour               | Your access stays open until {moment}.                                       | Доступ лишається відкритим до {moment}.                                        |
| Before our own second try                 | We will try the same card once more after {moment}.                          | Ми спробуємо списати з цієї картки ще раз після {moment}.                      |
| After our own second try                  | We will not charge this card again on our own.                               | Самі ми більше не списуватимемо з цієї картки.                                 |
| Under the buttons                         | A new card is paid on monobank’s page. After the payment you come back here. | Нова картка оплачується на сторінці monobank. Після оплати ти повернешся сюди. |
| Tries left, 1                             | {count} try left with this card                                              | Лишилася {count} спроба з цією карткою                                         |
| Tries left, 2 to 4                        | {count} tries left with this card                                            | Лишилося {count} спроби з цією карткою                                         |
| Tries left, 5                             | {count} tries left with this card                                            | Лишилося {count} спроб з цією карткою                                          |
| The button while it waits                 | Charging the card…                                                           | Списуємо з картки…                                                             |
| Under the waiting button                  | Waiting for the bank. This can take up to a minute.                          | Чекаємо на відповідь банку. Це може тривати до хвилини.                        |
| Paid: alert title                         | Payment received                                                             | Оплату отримано                                                                |
| Paid: the new date                        | Your access now lasts until {date}.                                          | Тепер доступ відкрито до {date}.                                               |
| Declined: alert title                     | The bank declined the card                                                   | Банк відхилив картку                                                           |
| Declined: what to do                      | Try again later, or pay with a new card.                                     | Спробуй пізніше або оплати новою карткою.                                      |
| The bank asks to confirm: alert title     | The bank is waiting for your confirmation                                    | Банк чекає на твоє підтвердження                                               |
| The bank asks to confirm: how long        | Confirm the payment on the bank’s page. The page works until {time}.         | Підтверди оплату на сторінці банку. Сторінка діє до {time}.                    |
| While the bank’s page opens               | Opening the bank’s page…                                                     | Відкриваємо сторінку банку…                                                    |
| No answer yet: alert title                | The bank has not answered yet                                                | Банк ще не відповів                                                            |
| No answer yet: what happens               | The result will appear here by itself. You do not need to pay a second time. | Результат з’явиться тут сам. Платити вдруге не потрібно.                       |
| No tries left, or no card                 | To keep your access, pay with a new card.                                    | Щоб зберегти доступ, оплати новою карткою.                                     |
| Back from monobank: alert title           | We are checking the payment                                                  | Перевіряємо оплату                                                             |
| Back from monobank: what happens          | The result will appear here by itself.                                       | Результат з’явиться тут сам.                                                   |
| Back from monobank, not paid: alert title | Nothing was paid                                                             | Оплата не відбулася                                                            |
| Back from monobank, not paid              | We did not take any money. Your access is still open until {moment}.         | Ми нічого не списали. Доступ, як і раніше, відкрито до {moment}.               |
| The program is gone: alert title          | This program is closed                                                       | Програму закрито                                                               |
| The program is gone: nothing can be paid  | It can no longer be paid for. Your access closes on {moment}.                | Оплатити її вже не можна. Доступ закриється {moment}.                          |

### Profile: closed

| String                | English                                                         | Ukrainian                                        |
| --------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| The date              | Your access ended on {date}.                                    | Доступ закінчився {date}.                        |
| Why: he cancelled     | The subscription was cancelled.                                 | Підписку було скасовано.                         |
| Why: the payment      | The payment did not go through.                                 | Оплата не пройшла.                               |
| Why: the period ended | The paid period ended.                                          | Оплачений період закінчився.                     |
| Nothing is lost       | Your records and your place in the program are waiting for you. | Твої рекорди й місце в програмі чекають на тебе. |

### Profile: nothing to buy

| String                   | English                                          | Ukrainian                                       |
| ------------------------ | ------------------------------------------------ | ----------------------------------------------- |
| Open: the coach gave it  | Your coach gave you this access.                 | Цей доступ надав тренер.                        |
| Open: off sale           | This program is not on sale now.                 | Зараз ця програма не продається.                |
| Open: what next          | To continue after this date, write to the coach. | Щоб продовжити після цієї дати, напиши тренеру. |
| Closed: cannot be bought | This program cannot be bought now.               | Зараз цю програму купити не можна.              |

### Profile: buttons

| String                                | English                    | Ukrainian                      |
| ------------------------------------- | -------------------------- | ------------------------------ |
| Button                                | Cancel subscription        | Скасувати підписку             |
| Button, opens the site                | Pay for the next period    | Оплатити наступний період      |
| Button, opens monobank                | Pay with a new card        | Оплатити новою карткою         |
| Button                                | Try this card again        | Спробувати цю картку ще раз    |
| Button                                | Open the bank’s page again | Відкрити сторінку банку ще раз |
| Button, opens the site                | Buy again                  | Купити ще раз                  |
| Button, opens the site’s contact page | Write to the coach         | Написати тренеру               |

### The dialog about cancelling

| String                                      | English                                                                | Ukrainian                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Title                                       | Cancel the subscription to {program}?                                  | Скасувати підписку на «{program}»?                                                 |
| Usual case, 1                               | Your access stays open until {date}.                                   | Доступ лишиться відкритим до {date}.                                               |
| Usual case, 2                               | Nothing more will be charged.                                          | Списань більше не буде.                                                            |
| Usual case, 3                               | The money already paid is not refunded.                                | Сплачені гроші не повертаються.                                                    |
| Usual case, 4                               | There is no way to undo this. To come back, you pay again.             | Скасування не можна відмінити. Щоб повернутися, треба буде оплатити знову.         |
| During a failed charge, 1                   | Your access closes right away.                                         | Доступ закриється одразу.                                                          |
| During a failed charge, 2                   | Nothing will be charged.                                               | Ми нічого не спишемо.                                                              |
| During a failed charge, 3                   | Your records and your place in the program stay.                       | Рекорди й місце в програмі збережуться.                                            |
| During a failed charge, 4                   | There is no way to undo this. To come back, you buy the program again. | Скасування не можна відмінити. Щоб повернутися, треба буде купити програму ще раз. |
| Button that cancels                         | Cancel subscription                                                    | Скасувати підписку                                                                 |
| Button that cancels, during a failed charge | Cancel and close access                                                | Скасувати й закрити доступ                                                         |
| Button that leaves                          | Keep subscription                                                      | Залишити підписку                                                                  |
| The cancelling button while it waits        | Cancelling…                                                            | Скасовуємо…                                                                        |
| Error                                       | We could not cancel the subscription. Try again.                       | Не вдалося скасувати підписку. Спробуй ще раз.                                     |

### Profile: around the cards

| String                            | English                                                                      | Ukrainian                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Loading, for screen readers       | Loading your subscriptions                                                   | Завантажуємо підписки                                                     |
| The section did not load          | We couldn’t load your subscriptions.                                         | Не вдалося завантажити підписки.                                          |
| Button                            | Try again                                                                    | Спробувати ще раз                                                         |
| Payments do not work              | Payments do not work right now. Try again later.                             | Оплата зараз не працює. Спробуй пізніше.                                  |
| An earlier payment is still going | An earlier payment is still going through. Wait a few minutes and try again. | Попередня оплата ще обробляється. Зачекай кілька хвилин і спробуй ще раз. |

### The closed program (timetable and workout)

| String                                | English                                                                                               | Ukrainian                                                                                  |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Title                                 | Access closed                                                                                         | Доступ закрито                                                                             |
| He cancelled, and the period is over  | The subscription was cancelled, and the paid period ended on {date}.                                  | Підписку було скасовано, оплачений період закінчився {date}.                               |
| The payment did not go through        | The payment did not go through, so your access ended on {date}.                                       | Оплата не пройшла, тому доступ закінчився {date}.                                          |
| The period ended                      | The paid period ended on {date}.                                                                      | Оплачений період закінчився {date}.                                                        |
| There is nothing to buy               | Your access ended on {date}. This program cannot be bought now.                                       | Доступ закінчився {date}. Зараз цю програму купити не можна.                               |
| Nothing is lost                       | Nothing is lost: your place in the program is kept, and your profile and records are still available. | Нічого не втрачено: місце в програмі збережено, а профіль і рекорди доступні, як і раніше. |
| Button, opens the program on the site | Renew access                                                                                          | Поновити доступ                                                                            |
| Button, opens the site’s contact page | Write to the coach                                                                                    | Написати тренеру                                                                           |
| Quiet link                            | Open your profile                                                                                     | Відкрити профіль                                                                           |
| Program switch, for screen readers    | access closed                                                                                         | доступ закрито                                                                             |

### The timetable while a payment is overdue

| String                             | English                                                             | Ukrainian                                       |
| ---------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| The line                           | The payment did not go through. Your access is open until {moment}. | Оплата не пройшла. Доступ відкрито до {moment}. |
| The way to the profile             | Open your profile                                                   | Відкрити профіль                                |
| Program switch, for screen readers | payment failed                                                      | оплата не пройшла                               |
