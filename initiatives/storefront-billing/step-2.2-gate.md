# Step 2.2 — gate record

**The step.** The purchase on the marketing site: the program's dialog takes the way to pay, the name and the email and leads to monobank; the page after the payment says what became of it. The server is 2.1, the site's languages are 0.4f2, the screens are the designer's (canvas 01, pages `Purchase` and `Purchase-spec`), written out in `step-2.2-screens.md` and `step-2.2-copy.md`.

## The contour, 2027-01-02

Sent to him in Russian in the step's thread and, shortened, in the project chat; he answered at once.

**His answers (2027-01-02).** To «Делим на два PR? Сначала модалка и сообщения, потом страница после оплаты. Чек-лист один, в конце» and «Прячем покупку за отдельной настройкой сайта? Пока она выключена, «Почати» ведёт в форму заявки, как сейчас, и заявки не теряются. Включим вместе с оплатой»: «1. да 2. да». So:

- two parts with a pull request each, 2.2a then 2.2b, 2.2b on top of 2.2a;
- one hand check for both, at the end of 2.2b;
- the sale on the site is behind a setting of its own, off by default, turned on together with the payments.

Standing for a payment step and told to him in the contour: the full mode, his hand check at the end. Standing by his rule of 2026-12-27: work branches are pushed and pull requests opened without a question, documents are merged, code waits for his word.

| Part | What it delivers                                                                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.2a | The setting; the second step of the dialog, up to monobank's page or the sign-in; the message above the programs for who came back from the sign-in without a payment; price and period in the page's language; the free program (SB-17); their words in the admin |
| 2.2b | The page after the payment with the repair of the address and the repeated letter; "try again" after a declined card; monobank's page and receipt in the buyer's language (SB-190); their words in the admin                                                       |

**Not in it.** The offer page and the line under the button that leads to it (0.4g: the page does not exist), the product's photo (0.4g), cancelling a subscription in the profile (2.3). The sales stay closed until both are there: the dialog says "cancel in your profile".

**The designer's question.** "Is the date of the next charge known when the dates of the access are not?" No: the server gives both dates together or neither (`orderAccessSchema`). It is drawn right. Told to him.

**Changed against the mockup, told to him in the contour:** two texts, in `step-2.2-copy.md`, "Changed by the planner".

**The idea of his check**, as he read it: on the local stack, buy in Ukrainian with auto-renewal and for one period; an email that has an account; a declined card; a mistyped address; the same program a second time; then shortly the same in English and on a phone, and one payment in monobank's test mode. The planner checks the English screens in a browser before him: the designer did not.

## Ruled by the planner before the run

- **Prices and periods in the page's language** come here from 0.4g: a Ukrainian dialog with "4 weeks" in it is half a dialog.
- **The offer line** is not built: nothing to link to. 0.4g adds it together with the page.
- **The page's own answer needs one more fact (2.2b):** with unknown dates the server does not say whether the buyer chose auto-renewal, so the page could not choose its sentence. The order's own choice is added to the answer.
- **Who comes back from the sign-in with a subscription that renews by itself** is told the day of the next charge (2.2a): the mockup shows it, the address of today does not carry it. He is signed in, so nobody else learns it.
- **The site moves the buyer to his language.** The platform sends everybody to the English address with the language as a parameter; the site goes to that language when it is enabled and stays English otherwise.
