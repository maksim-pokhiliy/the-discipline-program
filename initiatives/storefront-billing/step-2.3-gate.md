# Step 2.3 — gate record

**The step.** What an athlete sees of a subscription in the cabinet: the card in the profile (the state, the next charge, the cancel, both ways out of a failed charge), the closed program with its reason and a way back, and the line about an overdue payment on the timetable. The server of it is 1.2, 1.3 and 1.4; the screens are the designer's (canvas 14, 11 and 12, accepted in `design-2.3-subscription-review.md`), written out in `step-2.3-screens.md` and `step-2.3-copy.md`.

## The contour, 2027-01-02

He asked to start («чек-листов много не бывает, начинаем»), in parallel with 2.2 and 2.1d, and got the contour in Russian in the step's thread with one question on a card.

**His answer (2027-01-02).** To «Показать кнопку оплаты атлету, которому доступ дал тренер?»: **«Да, показать»**. An athlete whose access the coach gave pays for the next period by himself when the program is on sale; the period is added to the end of the given one. The mockup told him to write to the coach. At the launch every athlete of today has such an access (D-9).

**His condition on the language (D-36)** holds by the code: the words are picked on the server as on the sign-in pages (ADR 0047). If the plan needs a workaround, the question goes back to him.

Standing for a payment step and told to him in the contour: the full mode, two reviews, two parts with a pull request each, one hand check for both at the end, no migration. Work branches are pushed and pull requests opened without a question, documents are merged, code waits for his word.

| Part | What it delivers                                                                                                                                                                                                                       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.3a | The facts the server owes the screens (SB-231) with the price after a raise shown right; the section of the profile with every state of the card, the cancel, the new card and the repeat with the same card, the return from the bank |
| 2.3b | The closed program on the timetable and on a workout with its reason and a way back (SB-139); the line about an overdue payment; the marks on the program switch                                                                       |

**Not in it.** The iOS application, the screens of the coach and of the admin, a history of payments, a refund. "Buy again" opens the program on the site and sells once 2.2 is there and its setting is on.

**Told to him as the planner's own additions, his to refuse:** a hint beside every button that leads to the site to enter the same email there; no promise of a charge that will not come.

**The idea of his check**, as he read it: a cancel, a failed charge with both ways out, a closed program, the line on the timetable; in both languages and on a phone, and one payment with a new card in monobank's test mode.

## Ruled by the planner before the run

- **The access the coach gave, the program on sale** (his answer): the chip "Access open", the date, "Your coach gave you this access.", "It does not renew by itself.", "Pay for the next period" with its hint. Off sale: as drawn, "write to the coach".
- **The same email.** The site knows a buyer by the email alone: another address would open a second account and leave this one closed. So every button that leads to the site's dialog has a short line under it (`site.sameEmail`).
- **A charge that will not come is not promised.** A program closed for good, or an athlete whom the coach has taken out of it, is not charged (D-29.4, D-29.7, D-31.5), while the row still renews. The card then gives the date the access ends, says that nothing more will be charged and sends him to the coach.
- **One program behind two products** (a month and a quarter of the same program are two products today): a subscription whose programs another one covers cannot be paid for, and neither "not on sale" nor "write to the coach" is true of it. It gets one line of its own, `nobuy.covered`, and no button.
- **A free program** was not paid for: no price, no "paid period", no "buy again".
- **The price on a card that does not renew** is what he paid for the period he has, not today's.
- **Closed cards stay**, last in the list. Nothing hides them in this step.
