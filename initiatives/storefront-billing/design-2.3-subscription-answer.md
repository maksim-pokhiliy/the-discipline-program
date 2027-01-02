# Subscription in the athlete’s profile: copy and notes (2.3)

Jan 2, 2027, the second version: the planner's corrections are in. The designer's answer to `design-2.3-subscription.md`. The planner's reply is `design-2.3-subscription-review.md`.

## Where the frames are

The frames are three new pages, one in each existing mockup. Nothing that was there before is changed. Each page shows 390 px and desktop side by side and has tweaks for the state and for the language (English, Українська).

| Part of the brief                                                                  | Page                                                                                                                         | Tweaks                                                                                                                                         |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The subscription in the profile                                                 | [Profile Subscription](https://claude.ai/artifact/9hwtmXmYdYXCQ7J6z8D16v#page-Profile-Subscription) in Athlete’s Profile     | State (24 values, the failed charge step by step among them), Cancelling (the dialog: asking, waiting, error), Three programs or one, Language |
| 2. The closed program on the timetable, and 3. the line while a payment is overdue | [Plan Access States](https://claude.ai/artifact/6u5gSbEkBvCJ6SzEtULg95#page-Plan-Access-States) in Athlete’s Plan            | State (four closed variants and Payment overdue), Language                                                                                     |
| 2. The closed program on a link to one workout                                     | [Workout Closed Program](https://claude.ai/artifact/HTjHVGAgGfrdFVnHeu1VNv#page-Workout-Closed-Program) in Athlete’s Workout | State (four closed variants), Language                                                                                                         |

The profile page also works as a prototype. Try this card again waits and then is declined, with one try fewer each time. Pay with a new card goes through opening monobank’s page and checking to paid. Cancel subscription opens the dialog, and confirming changes the card.

The new pages use the final fonts, Inter and Science Gothic at width 50. The older pages beside them still show Barlow.

Every string of the frames, in both languages, is also in the project files as `step-2.3/copy.json`, generated from the same source as the frames.

After the planner’s review every state of the three pages was rendered in a browser at 390 px and on a desktop, in English and in Ukrainian: 26 states of the subscription card, 7 of the dialog, 3 of the section, 6 of the timetable and 5 of the workout. Nothing overflows. Three things were fixed from the render, and they are in the table of departures below.

## Where the design departs from the brief

The structure follows the planner’s lean: a card for each program, right under the identity card, an overdue one first, closed ones last, and no section at all without a subscription. The departures are in the details.

| What                                             | In the frames                                                                                                                                                                                                                                                                                                        | Why                                                                                                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour of a failed charge                        | Yellow (warning), with an icon and words. Red is kept for our own failures: the section did not load, cancelling failed, payments do not work                                                                                                                                                                        | The brief asks not to accuse. A card can fail for any cause, and red reads as his mistake                                                                           |
| Weight of the buttons                            | Only Pay with a new card is a filled orange button. Pay for the next period and Buy again are outlined. Cancel subscription is a quiet text button, and it turns red only inside the dialog                                                                                                                          | The screen has one job, to keep a subscriber in the 48 hours. Nothing else competes with that button                                                                |
| Tries left                                       | Shown after every declined try. Before the first try it shows only when 2 or fewer remain                                                                                                                                                                                                                            | Five tries on a fresh card is noise. After a decline it is the fact he needs                                                                                        |
| The hour                                         | Written as in the letters, 4 January, 14:30 Kyiv time, not in the time of the device                                                                                                                                                                                                                                 | The letter brings him to this screen, and both must name the same hour                                                                                              |
| The bank asks to confirm                         | The frame is the state after he comes back without confirming, because the bank’s page opens by itself. Open the bank’s page again stands first and is the filled button, Pay with a new card is outlined beside it, and Cancel subscription is open. Everything is locked only while a button he pressed is waiting | The planner’s rule: locked only while his own press is waiting. The bank’s page is the filled button here because confirming is the shortest way to keep the access |
| Back from monobank                               | The brief’s words are that the card updates by itself. The frame says the result will appear here by itself                                                                                                                                                                                                          | On this screen card means the bank card everywhere else                                                                                                             |
| Ukrainian past tense                             | Impersonal: Підписку було скасовано, not ти скасував                                                                                                                                                                                                                                                                 | The verb would need a gender, and the letters already speak this way                                                                                                |
| The line on the timetable                        | Pinned under the app header, outside the scrolling area. No close button                                                                                                                                                                                                                                             | The timetable scrolls to today by itself, so a line inside it would leave the screen. Pinned, it never covers the workout                                           |
| The program switch                               | The closed or overdue program carries an icon on its chip, and on a desktop a status line in the plan list                                                                                                                                                                                                           | The brief keeps the switch. Without a mark he learns that a program is closed only after opening it                                                                 |
| Desktop timetable, closed                        | The Plan weeks column on the right is hidden                                                                                                                                                                                                                                                                         | There are no weeks to move between                                                                                                                                  |
| The program is gone                              | No Cancel subscription button                                                                                                                                                                                                                                                                                        | Cancelling during a failed charge closes the access at once, and nothing can be paid anyway                                                                         |
| Open, nothing to buy                             | Write to the coach is a quiet link, not a button                                                                                                                                                                                                                                                                     | The brief says he can do nothing here. The link is the way out, not an action to push                                                                               |
| The dialog                                       | Keep subscription stands first and takes the focus when the dialog opens. The other button is Cancel subscription, or Cancel and close access during a failed charge                                                                                                                                                 | A dialog about cancelling with a button Cancel is the trap the brief names                                                                                          |
| Strings the brief does not list                  | A hint under the buttons that he pays on monobank’s page, comes back, and that the next charges are made from the new card. Opening the bank’s page and Opening monobank’s page. A line of confirmation right after cancelling. A variant of the amount line for a subscription without a card                       | Each answers a question the screen would otherwise leave open                                                                                                       |
| Links to the site, monobank and the contact page | No icon of an outside link on any of these buttons                                                                                                                                                                                                                                                                   | The planner’s answer: all three open in the same tab                                                                                                                |
| Desktop, three buttons in a card                 | When they do not fit one row, which is always the case in Ukrainian, Cancel subscription drops to its own row and stays on the right                                                                                                                                                                                 | Seen in the render. The labels are not shortened to fit                                                                                                             |
| A waiting button                                 | Its label is 12 px with tighter spacing, against 13 px on the other buttons                                                                                                                                                                                                                                          | Seen in the render: Відкриваємо сторінку monobank… broke into two lines at 390 px                                                                                   |
| The dialog on a desktop                          | 580 px wide, and its buttons do not break                                                                                                                                                                                                                                                                            | Seen in the render: at 480 px both Ukrainian buttons broke into two lines                                                                                           |
| The coach’s access ended, the program is on sale | The card and the wall give only the date, and the button is Renew access in both places. There is no line about records on the card                                                                                                                                                                                  | The planner’s words: nothing was cancelled and nothing was paid, so no reason is named                                                                              |

## The planner’s answers

The planner answered all six questions on 2 January 2027 and accepted the structure and the departures. The frames and the copy now follow the answers.

- Locking. Cancelling and paying are locked only while a button he pressed is waiting: charging the card, opening monobank’s page, opening the bank’s page. While the bank asks to confirm, a new card and cancelling are open, and Open the bank’s page again stands where Try this card again was. While there is no answer yet, or the payment is being checked after monobank, the two ways to pay are locked and cancelling is open.
- The new card becomes the card for the next charges, and the hint under the buttons now says so.
- The hour stays in Kyiv time with the label, as drawn.
- The site, monobank’s page and the contact page open in the same tab, so the icon of an outside link is gone from these buttons.
- The closed workout shows only the name of the program, as drawn.
- The closed card shows no price, as drawn.
- The dialog during a failed charge has a second variant of its second line for a payment he already started.
- When the hour of the bank’s page runs out, the card returns to the first state of a failed charge with one try fewer, and needs no frame of its own.
- Buy again in the profile and Renew access on the wall stay two names.

## Copy table

The table holds 101 strings in English and Ukrainian, in «ти», with buttons in the infinitive. The words follow the letters in `packages/email/src/words`. Names in braces come from code: `{program}`, `{amount}`, `{period}`, `{date}`, `{moment}` (a date with the hour and Kyiv time, as in the letters), `{count}`. The app’s other words, such as Plan, Records and Profile, stay in English for now.

Every string now has a frame. The three that had none got their own values of the state tweak: Charge failed · no card, Charge failed · after our second try and Charge failed · opening the bank page.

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

| String                                                      | English                 | Ukrainian               |
| ----------------------------------------------------------- | ----------------------- | ----------------------- |
| Renews by itself                                            | {amount} every {period} | {amount} кожні {period} |
| Renews by itself, a period of one (every week, every month) | {amount} every {period} | {amount} кожен {period} |
| Every other state with a price                              | {amount} for {period}   | {amount} за {period}    |
| Example of a period                                         | 4 weeks                 | 4 тижні                 |
| Example of a period of one                                  | month                   | місяць                  |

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

| String                                    | English                                                                                         | Ukrainian                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Alert title                               | The payment did not go through                                                                  | Оплата не пройшла                                                                                        |
| The amount                                | We could not charge {amount} to your card.                                                      | Не вдалося списати з картки {amount}.                                                                    |
| The amount, when we have no card          | We could not take {amount}, because we have no card for this subscription.                      | Ми не змогли отримати {amount}, бо не маємо збереженої картки.                                           |
| The deadline, with the hour               | Your access stays open until {moment}.                                                          | Доступ лишається відкритим до {moment}.                                                                  |
| Before our own second try                 | We will try the same card once more after {moment}.                                             | Ми спробуємо списати з цієї картки ще раз після {moment}.                                                |
| After our own second try                  | We will not charge this card again on our own.                                                  | Самі ми більше не списуватимемо з цієї картки.                                                           |
| Under the buttons                         | You pay on monobank’s page and come back here. The next charges will be made from the new card. | Оплата буде на сторінці monobank, після неї ти повернешся сюди. Наступні списання будуть з нової картки. |
| Tries left, 1                             | {count} try left with this card                                                                 | Лишилася {count} спроба з цією карткою                                                                   |
| Tries left, 2 to 4                        | {count} tries left with this card                                                               | Лишилося {count} спроби з цією карткою                                                                   |
| Tries left, 5                             | {count} tries left with this card                                                               | Лишилося {count} спроб з цією карткою                                                                    |
| The button while it waits                 | Charging the card…                                                                              | Списуємо з картки…                                                                                       |
| Under the waiting button                  | Waiting for the bank. This can take up to a minute.                                             | Чекаємо на відповідь банку. Це може тривати до хвилини.                                                  |
| Paid: alert title                         | Payment received                                                                                | Оплату отримано                                                                                          |
| Paid: the new date                        | Your access now lasts until {date}.                                                             | Тепер доступ відкрито до {date}.                                                                         |
| Declined: alert title                     | The bank declined the card                                                                      | Банк відхилив картку                                                                                     |
| Declined: what to do                      | Try again later, or pay with a new card.                                                        | Спробуй пізніше або оплати новою карткою.                                                                |
| The bank asks to confirm: alert title     | The bank is waiting for your confirmation                                                       | Банк чекає на твоє підтвердження                                                                         |
| The bank asks to confirm: how long        | Confirm the payment on the bank’s page. The page works until {moment}.                          | Підтверди оплату на сторінці банку. Сторінка діє до {moment}.                                            |
| While the bank’s page opens               | Opening the bank’s page…                                                                        | Відкриваємо сторінку банку…                                                                              |
| While monobank’s page opens               | Opening monobank’s page…                                                                        | Відкриваємо сторінку monobank…                                                                           |
| No answer yet: alert title                | The bank has not answered yet                                                                   | Банк ще не відповів                                                                                      |
| No answer yet: what happens               | The result will appear here by itself. You do not need to pay a second time.                    | Результат з’явиться тут сам. Платити вдруге не потрібно.                                                 |
| No tries left, or no card                 | To keep your access, pay with a new card.                                                       | Щоб зберегти доступ, оплати новою карткою.                                                               |
| Back from monobank: alert title           | We are checking the payment                                                                     | Перевіряємо оплату                                                                                       |
| Back from monobank: what happens          | The result will appear here by itself.                                                          | Результат з’явиться тут сам.                                                                             |
| Back from monobank, not paid: alert title | Nothing was paid                                                                                | Оплата не відбулася                                                                                      |
| Back from monobank, not paid              | We did not take any money. Your access is still open until {moment}.                            | Ми нічого не списали. Доступ, як і раніше, відкрито до {moment}.                                         |
| The program is gone: alert title          | This program is closed                                                                          | Програму закрито                                                                                         |
| The program is gone: nothing can be paid  | It can no longer be paid for. Your access closes on {moment}.                                   | Оплатити її вже не можна. Доступ закриється {moment}.                                                    |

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

| String                                           | English                    | Ukrainian                      |
| ------------------------------------------------ | -------------------------- | ------------------------------ |
| Button                                           | Cancel subscription        | Скасувати підписку             |
| Button, opens the site                           | Pay for the next period    | Оплатити наступний період      |
| Button, opens monobank                           | Pay with a new card        | Оплатити новою карткою         |
| Button                                           | Try this card again        | Спробувати цю картку ще раз    |
| Button                                           | Open the bank’s page again | Відкрити сторінку банку ще раз |
| Button, opens the site                           | Buy again                  | Купити ще раз                  |
| Button, opens the site; the coach’s access ended | Renew access               | Поновити доступ                |
| Button, opens the site’s contact page            | Write to the coach         | Написати тренеру               |

### The dialog about cancelling

| String                                                         | English                                                                                                          | Ukrainian                                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Title                                                          | Cancel the subscription to {program}?                                                                            | Скасувати підписку на «{program}»?                                                                   |
| Usual case, 1                                                  | Your access stays open until {date}.                                                                             | Доступ лишиться відкритим до {date}.                                                                 |
| Usual case, 2                                                  | Nothing more will be charged.                                                                                    | Списань більше не буде.                                                                              |
| Usual case, 3                                                  | The money already paid is not refunded.                                                                          | Сплачені гроші не повертаються.                                                                      |
| Usual case, 4                                                  | There is no way to undo this. To come back, you pay again.                                                       | Скасування не можна відмінити. Щоб повернутися, треба буде оплатити знову.                           |
| During a failed charge, 1                                      | Your access closes right away.                                                                                   | Доступ закриється одразу.                                                                            |
| During a failed charge, 2                                      | Nothing will be charged.                                                                                         | Ми нічого не спишемо.                                                                                |
| During a failed charge, 2, while a payment he started is going | If the payment you started still goes through, you get the period you paid for, and it will not renew by itself. | Якщо розпочата оплата все ж пройде, ти отримаєш оплачений період, і автоматично він не продовжиться. |
| During a failed charge, 3                                      | Your records and your place in the program stay.                                                                 | Рекорди й місце в програмі збережуться.                                                              |
| During a failed charge, 4                                      | There is no way to undo this. To come back, you buy the program again.                                           | Скасування не можна відмінити. Щоб повернутися, треба буде купити програму ще раз.                   |
| Button that cancels                                            | Cancel subscription                                                                                              | Скасувати підписку                                                                                   |
| Button that cancels, during a failed charge                    | Cancel and close access                                                                                          | Скасувати й закрити доступ                                                                           |
| Button that leaves                                             | Keep subscription                                                                                                | Залишити підписку                                                                                    |
| The cancelling button while it waits                           | Cancelling…                                                                                                      | Скасовуємо…                                                                                          |
| Error                                                          | We could not cancel the subscription. Try again.                                                                 | Не вдалося скасувати підписку. Спробуй ще раз.                                                       |

### Profile: around the cards

| String                            | English                                                                      | Ukrainian                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Loading, for screen readers       | Loading your subscriptions                                                   | Завантажуємо підписки                                                     |
| The section did not load          | We couldn’t load your subscriptions.                                         | Не вдалося завантажити підписки.                                          |
| Button                            | Try again                                                                    | Спробувати ще раз                                                         |
| Payments do not work              | Payments do not work right now. Try again later.                             | Оплата зараз не працює. Спробуй пізніше.                                  |
| An earlier payment is still going | An earlier payment is still going through. Wait a few minutes and try again. | Попередня оплата ще обробляється. Зачекай кілька хвилин і спробуй ще раз. |

### The closed program (timetable and workout)

| String                                           | English                                                                                               | Ukrainian                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Title                                            | Access closed                                                                                         | Доступ закрито                                                                             |
| He cancelled, and the period is over             | The subscription was cancelled, and your access ended on {date}.                                      | Підписку було скасовано, доступ закінчився {date}.                                         |
| The payment did not go through                   | The payment did not go through, so your access ended on {date}.                                       | Оплата не пройшла, тому доступ закінчився {date}.                                          |
| The period ended                                 | The paid period is over, and your access ended on {date}.                                             | Оплачений період завершився, доступ закінчився {date}.                                     |
| The coach’s access ended, the program is on sale | Your access ended on {date}.                                                                          | Доступ закінчився {date}.                                                                  |
| There is nothing to buy                          | Your access ended on {date}. This program cannot be bought now.                                       | Доступ закінчився {date}. Зараз цю програму купити не можна.                               |
| Nothing is lost                                  | Nothing is lost: your place in the program is kept, and your profile and records are still available. | Нічого не втрачено: місце в програмі збережено, а профіль і рекорди доступні, як і раніше. |
| Button, opens the program on the site            | Renew access                                                                                          | Поновити доступ                                                                            |
| Button, opens the site’s contact page            | Write to the coach                                                                                    | Написати тренеру                                                                           |
| Quiet link                                       | Open your profile                                                                                     | Відкрити профіль                                                                           |
| Program switch, for screen readers               | access closed                                                                                         | доступ закрито                                                                             |

### The timetable while a payment is overdue

| String                             | English                                                             | Ukrainian                                       |
| ---------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| The line                           | The payment did not go through. Your access is open until {moment}. | Оплата не пройшла. Доступ відкрито до {moment}. |
| The way to the profile             | Open your profile                                                   | Відкрити профіль                                |
| Program switch, for screen readers | payment failed                                                      | оплата не пройшла                               |
