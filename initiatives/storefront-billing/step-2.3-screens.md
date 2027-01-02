# Step 2.3 — the screens of the subscription

The designer's frames (canvas 14, page `Profile Subscription`, version `1798895687-1d59`; canvas 11, page `Plan Access States`; canvas 12, page `Workout Closed Program`; 2027-01-02) written out for whoever builds them without opening the canvas. The words are in `step-2.3-copy.md` and are named here by their keys. The canvas is a target drawn with the design system's tokens, never a reason to write a control of our own: a button, a dialog, an alert, a chip, a skeleton comes from MUI and `packages/mui` / `packages/ui`, and where the frame and the project's component differ by a few pixels the component wins.

"Phone" and "desktop" split where the platform's layout splits them today.

# Part A: the profile (2.3a)

## The section

On the profile page right under the card with the name, above "Training Level". The heading `section.title` and under it `section.caption`, in the look of the headings that stand on that page. Absent as a whole when the athlete has no subscription.

- **Loading:** one card of placeholders that pulses, `role="status"` with the name `around.loading`.
- **Not loaded:** an error alert with `around.loadError` and the button `around.retry`.
- **The order:** a failed charge first, then the open ones, the closed ones last; inside a group the order of the server.

## The card

A bordered paper, 16 px inside, 14 px between the blocks; with a failed charge the border is the warning colour at less than half strength. The card is a region named by the program. From top to bottom, each block only where the state has it:

1. the flash: a success icon and one line, `role="status"`;
2. the head: the program (`h3`, 16 px, semibold), under it the price in the secondary colour; on the right a chip with an icon. The chip drops to its own row when there is no room;
3. the alert: an icon or a spinner, a title, lines; `role="status"`;
4. lines of text, the first of them in the primary colour, the others secondary;
5. the notice: an alert with one line, `role="alert"`;
6. the actions: one under the other in full width on a phone (44 px high); in a row that wraps on a desktop (40 px), where the cancel stands at the right end;
7. notes: 12 px, secondary.

| Chip             | Icon            | Colour  |
| ---------------- | --------------- | ------- |
| `chip.renews`    | `autorenew`     | success |
| `chip.once`      | `event`         | info    |
| `chip.cancelled` | `event_busy`    | neutral |
| `chip.failed`    | `error_outline` | warning |
| `chip.checking`  | `hourglass_top` | info    |
| `chip.closed`    | `lock`          | neutral |
| `chip.open`      | `lock_open`     | success |

**The looks of an action.** _Filled_: the one button of the screen that is filled with the primary colour. _Outlined_: neutral. _Accent_: outlined in the primary colour. _Quiet_: a text button in the secondary colour. A button that waits is outlined, carries a spinner and its waiting label, and is `aria-busy`. A locked one is disabled. Links to the site, to monobank and to the contact page open in the same tab and carry no icon of an outside link.

### No charge has failed

| State                                                                            | Chip                                            | Price             | Lines                                                                               | Actions                   | Notes                         |
| -------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------- | ------------------------- | ----------------------------- |
| Renews by itself                                                                 | `chip.renews`                                   | `price.recurring` | `renews.next`                                                                       | `action.cancel` (quiet)   |                               |
| Renews, but the charge will not come (the program is closed, or he is out of it) | `chip.open`                                     |                   | `once.until`, `cancelled.noCharge`, `nobuy.after`                                   | `action.coach` (quiet)    |                               |
| One period, paid                                                                 | `chip.once`                                     | `price.once`      | `once.until`, `once.noRenew`                                                        | `action.payNext` (accent) | `once.hint`, `site.sameEmail` |
| Cancelled, still open                                                            | `chip.cancelled`                                | `price.once`      | `cancelled.done`, `once.until` (primary), `cancelled.noCharge`                      | `action.payNext` (accent) | `once.hint`, `site.sameEmail` |
| Given by the coach, on sale                                                      | `chip.open`                                     |                   | `once.until`, `nobuy.coach`, `once.noRenew`                                         | `action.payNext` (accent) | `once.hint`, `site.sameEmail` |
| Given by the coach, nothing to buy                                               | `chip.open`                                     |                   | `once.until`, `nobuy.coach`, `nobuy.after`                                          | `action.coach` (quiet)    |                               |
| One period or cancelled, off sale                                                | `chip.open`, or `chip.cancelled` after a cancel |                   | `once.until`, `nobuy.offSale`, `nobuy.after`; after a cancel `cancelled.done` first | `action.coach` (quiet)    |                               |
| One period, cancelled or given, covered by another subscription                  | as above                                        | as above          | `once.until`, `nobuy.covered`                                                       | none                      |                               |
| A free program                                                                   | `chip.open`                                     |                   | `once.until`, `once.noRenew`, `nobuy.after`                                         | `action.coach` (quiet)    |                               |

Right after a cancel the card carries the flash `cancelled.flash`; a reload shows it without.

### The charge has failed, the access is still open

The chip is `chip.failed` and the price `price.recurring` unless the table says otherwise. "The usual alert" is a warning: `failed.title`, then `failed.notCharged`, then `failed.openUntil` (semibold). "The usual actions" are `action.newCard` (filled, the icon of a card), `action.tryAgain` (outlined) while the card may be tried, `action.cancel` (quiet). "The usual notes" are the tries left when two or fewer are left, then `failed.monoHint`.

| State                                        | The alert                                                                                                                        | Actions                                                                  | Notes                                    |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------- |
| Our own repeat is still to come              | the usual one and `failed.willTry`                                                                                               | the usual ones                                                           | the usual ones                           |
| No repeat of ours any more                   | the usual one and `failed.noMoreTries`                                                                                           | the usual ones                                                           | the usual ones                           |
| No card is stored                            | warning: `failed.title`, `failed.noCard`, `failed.openUntil`, `failed.onlyNew`                                                   | `action.newCard`, `action.cancel`                                        | `failed.monoHint`                        |
| No try left with this card                   | warning: `failed.title`, `failed.onlyNew`, `failed.openUntil`                                                                    | `action.newCard`, `action.cancel`                                        | `failed.monoHint`                        |
| He pressed "try again", the bank is thinking | the usual one                                                                                                                    | all locked; `action.tryAgain` waits as `failed.charging`                 | `failed.chargingNote`                    |
| Declined just now                            | warning: `failed.declined.title`, `failed.declined.text`, `failed.openUntil`                                                     | the usual ones                                                           | the tries left always, `failed.monoHint` |
| The bank asks him to confirm                 | info: `failed.confirm.title`, `failed.confirm.text` with the hour the page ends, `failed.openUntil`                              | `action.openBank` (filled), `action.newCard` (outlined), `action.cancel` | `failed.monoHint`                        |
| The bank's page is opening                   | as above                                                                                                                         | all locked; the first waits as `failed.confirm.opening`                  |                                          |
| monobank's page is opening                   | the usual one                                                                                                                    | all locked; `action.newCard` waits as `failed.openingMono`               |                                          |
| A charge has no answer yet                   | info with a spinner: `failed.pending.title`, `failed.pending.text`, `failed.openUntil`                                           | the two ways to pay locked, the cancel open                              |                                          |
| Back from the bank, not known yet            | info with a spinner: `failed.checking.title`, `failed.checking.text`, `failed.openUntil`; the chip is `chip.checking`            | the two ways to pay locked, the cancel open                              |                                          |
| Back from the bank, nothing was paid         | warning: `failed.nothingPaid.title`, `failed.nothingPaid.text`                                                                   | the usual ones                                                           | the usual ones                           |
| Paid just now                                | success: `failed.paid.title`, `failed.paid.text`. The rest of the card is "renews by itself", and the border is the ordinary one | `action.cancel`                                                          |                                          |
| The program is closed for good               | warning: `failed.gone.title`, `failed.gone.text`; no price                                                                       | `action.coach` (accent)                                                  |                                          |
| Payments do not work                         | the usual one, and the notice `around.paymentsDown` (error)                                                                      | the usual ones                                                           | the usual ones                           |
| An earlier payment is still going            | the usual one, and the notice `around.earlierPayment` (info)                                                                     | the usual ones                                                           | the usual ones                           |

### The access is closed

The chip is `chip.closed`, there is no price.

| State                                                | Lines                                              | Actions                    | Notes            |
| ---------------------------------------------------- | -------------------------------------------------- | -------------------------- | ---------------- |
| He cancelled, the payment failed, the period is over | `closed.endedOn`, `closed.reason.*`, `closed.kept` | `action.buyAgain` (accent) | `site.sameEmail` |
| The coach's access or a free program is over         | `closed.endedOn`                                   | `action.renew` (accent)    | `site.sameEmail` |
| Nothing to buy, whoever gave it                      | `closed.endedOn`, `nobuy.closed`, `closed.kept`    | `action.coach` (accent)    |                  |
| Covered by another subscription                      | `closed.endedOn`, `nobuy.covered`                  | none                       |                  |

## The dialog about cancelling

At most 358 px wide on a phone and 580 px on a desktop. The title `dialog.title`, four lines with an icon each, the buttons: `dialog.keep` (outlined) first, then the one that cancels (filled with the error colour); one under the other on a phone, at the right end of a row on a desktop, where neither breaks into two lines. The focus goes to `dialog.keep`. The cross, Escape and a press beside the dialog mean "keep".

| Line | No charge has failed                   | A charge has failed                                                                                                                                                 |
| ---- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | `dialog.stays` (calendar, success)     | `dialog.failed.now` (lock, warning)                                                                                                                                 |
| 2    | `dialog.noCharge` (a card crossed out) | `dialog.failed.noCharge` (a card crossed out); while a payment is going (the bank asks to confirm, no answer yet, back from the bank) `dialog.failed.ifPaid` (info) |
| 3    | `dialog.noRefund` (money crossed out)  | `dialog.failed.kept` (a cup)                                                                                                                                        |
| 4    | `dialog.comeBack` (an arrow back)      | `dialog.failed.comeBack` (an arrow back)                                                                                                                            |

The button that cancels is `dialog.confirm`, with a failed charge `dialog.confirmNow`. While it waits both are locked, it shows a spinner and `dialog.waiting`, and the dialog cannot be closed. When it fails, an error alert with `dialog.error` stands above the buttons and both can be pressed again.

# Part B: the closed program and the overdue line (2.3b)

## The closed program

On the timetable the wall stands in the place of the days, on a workout in the place of the workout. Centred: a dashed circle with a lock (56 px on a phone, 64 on a desktop), `wall.title` (`h2`, the display font, 22 and 28 px), the reason (14 px, primary), `wall.kept` (14 px, secondary), a filled button (full width up to 300 px on a phone; at least 220 px on a desktop), under it the quiet link `wall.profile`.

| State                                                | The reason                                      | The button                                                       |
| ---------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| He cancelled; the payment failed; the period is over | `wall.cancelled`, `wall.payment`, `wall.period` | `wall.renew`: the program on the site; under it `site.sameEmail` |
| The coach's or a free access is over, on sale        | `wall.ended`                                    | `wall.renew`; under it `site.sameEmail`                          |
| Nothing to buy                                       | `wall.noBuy`                                    | `wall.coach`: the site's contact page                            |

**The timetable around it.** The program switch stays, so that the other programs are in reach. The chip of a closed program carries a lock, that of an overdue one the error icon in the warning colour; read aloud each says its name and then `wall.chipClosed` or `overdue.chip`. In the list of programs on a desktop the same stands as a status line. The column with the plan's weeks is hidden when the program is closed. The workout shows only the program's name above the wall.

## The line about an overdue payment

A strip pinned under the app's header (on a desktop on top of the middle column), outside what scrolls, `role="status"`: a dark warning background with a warning border, `overdue.line` and the link `overdue.profile` with an arrow. It cannot be closed and covers nothing. It stands for the program that is open in the timetable.
