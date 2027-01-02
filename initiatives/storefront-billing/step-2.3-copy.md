# Step 2.3 — the words

The designer's strings in English and Ukrainian (`design-2.3-subscription-answer.md`, 2027-01-02) with the keys of his frames, and the planner's additions at the end. A key is a name for the prompt and the tests' tables, not a path the code has to follow. Apostrophes are written as the project writes them: straight in English, ’ in Ukrainian.

Places: `{program}` the title; `{amount}`, `{date}` (a day with its year) and `{moment}` (the day, the hour and "Kyiv time") exactly as the letters write them (`packages/email/src/format.ts`); `{period}` a period in words; `{count}` a number. The mockup leaves the year out of a moment: the letters keep it and the letters win.

### Profile: the section

| Key               | English                                             | Ukrainian                                   |
| ----------------- | --------------------------------------------------- | ------------------------------------------- |
| `section.title`   | Subscriptions                                       | Підписки                                    |
| `section.caption` | Your access to the programs and the charges for it. | Твій доступ до програм і списання за нього. |

### Profile: the status of a subscription

| Key              | English              | Ukrainian          |
| ---------------- | -------------------- | ------------------ |
| `chip.renews`    | Renews by itself     | Автопродовження    |
| `chip.once`      | One period           | Один період        |
| `chip.cancelled` | Cancelled            | Скасовано          |
| `chip.failed`    | Payment failed       | Оплата не пройшла  |
| `chip.checking`  | Checking the payment | Перевіряємо оплату |
| `chip.closed`    | Access closed        | Доступ закрито     |
| `chip.open`      | Access open          | Доступ відкрито    |

### Profile: the amount and the period

| Key                  | English                 | Ukrainian               |
| -------------------- | ----------------------- | ----------------------- |
| `price.recurring`    | {amount} every {period} | {amount} кожні {period} |
| `price.recurringOne` | {amount} every {period} | {amount} кожен {period} |
| `price.once`         | {amount} for {period}   | {amount} за {period}    |

### Profile: renews by itself

| Key           | English                                                | Ukrainian                                                         |
| ------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| `renews.next` | It renews by itself, and the next charge is on {date}. | Підписка продовжиться автоматично, наступне списання буде {date}. |

### Profile: one period

| Key            | English                                                                               | Ukrainian                                                                      |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `once.until`   | Your access lasts until {date}.                                                       | Доступ відкрито до {date}.                                                     |
| `once.noRenew` | It does not renew by itself.                                                          | Автоматично доступ не продовжиться.                                            |
| `once.hint`    | The new period is added to the end of the current one, so paying early loses nothing. | Новий період додасться до кінця поточного, тож рання оплата нічого не забирає. |

### Profile: cancelled, still open

| Key                  | English                              | Ukrainian                   |
| -------------------- | ------------------------------------ | --------------------------- |
| `cancelled.done`     | The subscription is cancelled.       | Підписку скасовано.         |
| `cancelled.noCharge` | There will be no further charge.     | Списань більше не буде.     |
| `cancelled.flash`    | Done. The subscription is cancelled. | Готово. Підписку скасовано. |

### Profile: the charge failed

| Key                        | English                                                                                         | Ukrainian                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `failed.title`             | The payment did not go through                                                                  | Оплата не пройшла                                                                                        |
| `failed.notCharged`        | We could not charge {amount} to your card.                                                      | Не вдалося списати з картки {amount}.                                                                    |
| `failed.noCard`            | We could not take {amount}, because we have no card for this subscription.                      | Ми не змогли отримати {amount}, бо не маємо збереженої картки.                                           |
| `failed.openUntil`         | Your access stays open until {moment}.                                                          | Доступ лишається відкритим до {moment}.                                                                  |
| `failed.willTry`           | We will try the same card once more after {moment}.                                             | Ми спробуємо списати з цієї картки ще раз після {moment}.                                                |
| `failed.noMoreTries`       | We will not charge this card again on our own.                                                  | Самі ми більше не списуватимемо з цієї картки.                                                           |
| `failed.monoHint`          | You pay on monobank's page and come back here. The next charges will be made from the new card. | Оплата буде на сторінці monobank, після неї ти повернешся сюди. Наступні списання будуть з нової картки. |
| `failed.tries.one`         | {count} try left with this card                                                                 | Лишилася {count} спроба з цією карткою                                                                   |
| `failed.tries.few`         | {count} tries left with this card                                                               | Лишилося {count} спроби з цією карткою                                                                   |
| `failed.tries.many`        | {count} tries left with this card                                                               | Лишилося {count} спроб з цією карткою                                                                    |
| `failed.charging`          | Charging the card…                                                                              | Списуємо з картки…                                                                                       |
| `failed.chargingNote`      | Waiting for the bank. This can take up to a minute.                                             | Чекаємо на відповідь банку. Це може тривати до хвилини.                                                  |
| `failed.paid.title`        | Payment received                                                                                | Оплату отримано                                                                                          |
| `failed.paid.text`         | Your access now lasts until {date}.                                                             | Тепер доступ відкрито до {date}.                                                                         |
| `failed.declined.title`    | The bank declined the card                                                                      | Банк відхилив картку                                                                                     |
| `failed.declined.text`     | Try again later, or pay with a new card.                                                        | Спробуй пізніше або оплати новою карткою.                                                                |
| `failed.confirm.title`     | The bank is waiting for your confirmation                                                       | Банк чекає на твоє підтвердження                                                                         |
| `failed.confirm.text`      | Confirm the payment on the bank's page. The page works until {moment}.                          | Підтверди оплату на сторінці банку. Сторінка діє до {moment}.                                            |
| `failed.confirm.opening`   | Opening the bank's page…                                                                        | Відкриваємо сторінку банку…                                                                              |
| `failed.openingMono`       | Opening monobank's page…                                                                        | Відкриваємо сторінку monobank…                                                                           |
| `failed.pending.title`     | The bank has not answered yet                                                                   | Банк ще не відповів                                                                                      |
| `failed.pending.text`      | The result will appear here by itself. You do not need to pay a second time.                    | Результат з’явиться тут сам. Платити вдруге не потрібно.                                                 |
| `failed.onlyNew`           | To keep your access, pay with a new card.                                                       | Щоб зберегти доступ, оплати новою карткою.                                                               |
| `failed.checking.title`    | We are checking the payment                                                                     | Перевіряємо оплату                                                                                       |
| `failed.checking.text`     | The result will appear here by itself.                                                          | Результат з’явиться тут сам.                                                                             |
| `failed.nothingPaid.title` | Nothing was paid                                                                                | Оплата не відбулася                                                                                      |
| `failed.nothingPaid.text`  | We did not take any money. Your access is still open until {moment}.                            | Ми нічого не списали. Доступ, як і раніше, відкрито до {moment}.                                         |
| `failed.gone.title`        | This program is closed                                                                          | Програму закрито                                                                                         |
| `failed.gone.text`         | It can no longer be paid for. Your access closes on {moment}.                                   | Оплатити її вже не можна. Доступ закриється {moment}.                                                    |

### Profile: closed

| Key                       | English                                                         | Ukrainian                                        |
| ------------------------- | --------------------------------------------------------------- | ------------------------------------------------ |
| `closed.endedOn`          | Your access ended on {date}.                                    | Доступ закінчився {date}.                        |
| `closed.reason.cancelled` | The subscription was cancelled.                                 | Підписку було скасовано.                         |
| `closed.reason.payment`   | The payment did not go through.                                 | Оплата не пройшла.                               |
| `closed.reason.period`    | The paid period ended.                                          | Оплачений період закінчився.                     |
| `closed.kept`             | Your records and your place in the program are waiting for you. | Твої рекорди й місце в програмі чекають на тебе. |

### Profile: nothing to buy

| Key             | English                                          | Ukrainian                                       |
| --------------- | ------------------------------------------------ | ----------------------------------------------- |
| `nobuy.coach`   | Your coach gave you this access.                 | Цей доступ надав тренер.                        |
| `nobuy.offSale` | This program is not on sale now.                 | Зараз ця програма не продається.                |
| `nobuy.after`   | To continue after this date, write to the coach. | Щоб продовжити після цієї дати, напиши тренеру. |
| `nobuy.closed`  | This program cannot be bought now.               | Зараз цю програму купити не можна.              |

### Profile: buttons

| Key               | English                    | Ukrainian                      |
| ----------------- | -------------------------- | ------------------------------ |
| `action.cancel`   | Cancel subscription        | Скасувати підписку             |
| `action.payNext`  | Pay for the next period    | Оплатити наступний період      |
| `action.newCard`  | Pay with a new card        | Оплатити новою карткою         |
| `action.tryAgain` | Try this card again        | Спробувати цю картку ще раз    |
| `action.openBank` | Open the bank's page again | Відкрити сторінку банку ще раз |
| `action.buyAgain` | Buy again                  | Купити ще раз                  |
| `action.renew`    | Renew access               | Поновити доступ                |
| `action.coach`    | Write to the coach         | Написати тренеру               |

### The dialog about cancelling

| Key                      | English                                                                                                          | Ukrainian                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `dialog.title`           | Cancel the subscription to {program}?                                                                            | Скасувати підписку на «{program}»?                                                                   |
| `dialog.stays`           | Your access stays open until {date}.                                                                             | Доступ лишиться відкритим до {date}.                                                                 |
| `dialog.noCharge`        | Nothing more will be charged.                                                                                    | Списань більше не буде.                                                                              |
| `dialog.noRefund`        | The money already paid is not refunded.                                                                          | Сплачені гроші не повертаються.                                                                      |
| `dialog.comeBack`        | There is no way to undo this. To come back, you pay again.                                                       | Скасування не можна відмінити. Щоб повернутися, треба буде оплатити знову.                           |
| `dialog.failed.now`      | Your access closes right away.                                                                                   | Доступ закриється одразу.                                                                            |
| `dialog.failed.noCharge` | Nothing will be charged.                                                                                         | Ми нічого не спишемо.                                                                                |
| `dialog.failed.ifPaid`   | If the payment you started still goes through, you get the period you paid for, and it will not renew by itself. | Якщо розпочата оплата все ж пройде, ти отримаєш оплачений період, і автоматично він не продовжиться. |
| `dialog.failed.kept`     | Your records and your place in the program stay.                                                                 | Рекорди й місце в програмі збережуться.                                                              |
| `dialog.failed.comeBack` | There is no way to undo this. To come back, you buy the program again.                                           | Скасування не можна відмінити. Щоб повернутися, треба буде купити програму ще раз.                   |
| `dialog.confirm`         | Cancel subscription                                                                                              | Скасувати підписку                                                                                   |
| `dialog.confirmNow`      | Cancel and close access                                                                                          | Скасувати й закрити доступ                                                                           |
| `dialog.keep`            | Keep subscription                                                                                                | Залишити підписку                                                                                    |
| `dialog.waiting`         | Cancelling…                                                                                                      | Скасовуємо…                                                                                          |
| `dialog.error`           | We could not cancel the subscription. Try again.                                                                 | Не вдалося скасувати підписку. Спробуй ще раз.                                                       |

### Profile: around the cards

| Key                     | English                                                                      | Ukrainian                                                                 |
| ----------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `around.loading`        | Loading your subscriptions                                                   | Завантажуємо підписки                                                     |
| `around.loadError`      | We couldn't load your subscriptions.                                         | Не вдалося завантажити підписки.                                          |
| `around.retry`          | Try again                                                                    | Спробувати ще раз                                                         |
| `around.paymentsDown`   | Payments do not work right now. Try again later.                             | Оплата зараз не працює. Спробуй пізніше.                                  |
| `around.earlierPayment` | An earlier payment is still going through. Wait a few minutes and try again. | Попередня оплата ще обробляється. Зачекай кілька хвилин і спробуй ще раз. |

### The closed program (timetable and workout)

| Key               | English                                                                                               | Ukrainian                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `wall.title`      | Access closed                                                                                         | Доступ закрито                                                                             |
| `wall.cancelled`  | The subscription was cancelled, and your access ended on {date}.                                      | Підписку було скасовано, доступ закінчився {date}.                                         |
| `wall.payment`    | The payment did not go through, so your access ended on {date}.                                       | Оплата не пройшла, тому доступ закінчився {date}.                                          |
| `wall.period`     | The paid period is over, and your access ended on {date}.                                             | Оплачений період завершився, доступ закінчився {date}.                                     |
| `wall.ended`      | Your access ended on {date}.                                                                          | Доступ закінчився {date}.                                                                  |
| `wall.noBuy`      | Your access ended on {date}. This program cannot be bought now.                                       | Доступ закінчився {date}. Зараз цю програму купити не можна.                               |
| `wall.kept`       | Nothing is lost: your place in the program is kept, and your profile and records are still available. | Нічого не втрачено: місце в програмі збережено, а профіль і рекорди доступні, як і раніше. |
| `wall.renew`      | Renew access                                                                                          | Поновити доступ                                                                            |
| `wall.coach`      | Write to the coach                                                                                    | Написати тренеру                                                                           |
| `wall.profile`    | Open your profile                                                                                     | Відкрити профіль                                                                           |
| `wall.chipClosed` | access closed                                                                                         | доступ закрито                                                                             |

### The timetable while a payment is overdue

| Key               | English                                                             | Ukrainian                                       |
| ----------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| `overdue.line`    | The payment did not go through. Your access is open until {moment}. | Оплата не пройшла. Доступ відкрито до {moment}. |
| `overdue.profile` | Open your profile                                                   | Відкрити профіль                                |
| `overdue.chip`    | payment failed                                                      | оплата не пройшла                               |

## The period in words

`{period}` after "every", "кожні", "кожен", "for", "за": with a count of one the unit alone (week, month; тиждень, місяць), otherwise the number and the unit in its plural form (4 weeks, 3 months; 4 тижні, 3 місяці, 5 днів). `price.recurringOne` and «кожен» stand for a count of exactly one.

## Added by the planner

| Key              | English                                                                                | Ukrainian                                                                      | Where                                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `site.sameEmail` | On the site, enter the same email you use here. The payment then goes to this account. | На сайті вкажи той самий email, що й тут. Тоді оплата потрапить на цей акаунт. | Under `action.payNext`, `action.buyAgain`, `action.renew` and `wall.renew`                                                                       |
| `nobuy.covered`  | Your other subscription covers this program.                                           | Цю програму покриває інша твоя підписка.                                       | A subscription whose programs are all paid for in another product: open, in the place of `nobuy.offSale`; closed, in the place of `nobuy.closed` |

Taken from the designer's own strings for a new place: a renewing subscription that will not be charged any more shows `once.until`, `cancelled.noCharge` and `nobuy.after`.

Since his yes of 2027-01-02, an access given by the coach with the program on sale shows `once.until`, `nobuy.coach`, `once.noRenew`, the button `action.payNext` and under it `once.hint` and `site.sameEmail`.
