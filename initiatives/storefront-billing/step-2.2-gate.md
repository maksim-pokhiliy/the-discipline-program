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

## 2.2a — ruled after the research, before the design (2027-01-02)

The research read the tree at `267f6b1`. What it found and the planner ruled; where a line here and `step-2.2a-prompt.md` disagree, this one wins.

- **G1 — an edited price.** The admin edits the active price in place and the order names only the price's id, so a dialog opened before an edit can say one amount and monobank's page another. The order is not given the amount the buyer saw. Monobank's page names the program, the period and the amount before the card is entered, and SB-16 (a changed price is a new row, the old one is no longer sold) is due before the first live subscription and closes it at the root. SB-16 then also gives the site its sentence for "the price has changed", since "has just gone off sale" would be untrue.
- **G2 — a payment in the grace.** Who signs in during the grace pays his own terms (D-30.4), and the new period starts where the old one ended (D-29), so the next charge comes up to two days earlier than the dialog said, just under four at the limit. The dialog speaks of a new purchase and knows nobody's subscription; the amount stands on monobank's page, the real day in the letter and, from 2.3, in the profile, where a payment in the grace normally starts. Nothing changes in this step. In "Sacred" of the prompt read: nobody is charged an amount he was not shown before he entered his card.
- **G3 — what can be bought here.** The served product says it by one boolean that the server computes with `saleRefusalOf` itself, for one period and for a price above zero, from the same query. An absent value reads as "no". No plan is bound to a product by any screen before 3.1, so the setting alone sells nothing until a binding exists; `docs/DEPLOY.md` says so beside the setting.
- **G4 — the setting** is a variable of the server, not `NEXT_PUBLIC_`: two words, `on` and `off`, checked at the start, compared with `on` and nothing else, read once where the site's data is built. With it off the words of the purchase do not leave the server.
- **G5 — the language.** The English root layout moves the visitor, told of the address by the proxy through a request header that the proxy always sets itself. A page or `generateMetadata` below `loading.tsx` answers 200 and a refresh, so neither is used. `lang` leaves the address on the way.
- **G6 — the request.** A client instance of its own: no repeat, 120 s for the try and for the total. A press without a connection fails at once and is not sent later. `404` (the price is gone) is read as off sale.
- **G7 — already yours.** The day of the next charge is a parameter of its own, never together with `until`; `renew` stays what the order chose. Where other purchases cover the program, the title is the program he ordered, the day is the earliest end, and a next charge is told only when none of them ends.
- **G8 — back without a program or a language.** "Payments do not work" from the platform's own route carries neither, and an unknown link carries no language. Both are ordinary cases: the English page, no "try again". The platform's route is not touched.
- **G9 — the words** are split by what the buyer sees into sections of 8 to 16 words. The rule about placeholders stands on the save and beside the field, never in the schema that serves; a stored text whose placeholders are wrong falls back as a blank one does.
- **G10 — the amount** has the letters' form everywhere on the site: `2,400 UAH`, `2 400 ₴`, decimals only for a broken amount, `8 March 2027`, `8 березня 2027`. A third language takes its own tag with the English form. The calendar goes to `contracts/common`, the writing of a day and an amount to `shared/helpers`.
- **G11 — Back from monobank.** `no-store` makes Chromium load a fresh page; Safari may restore the frozen one, so a restored page is an event of the dialog and is tested as one.
- **G12 — `grid.offerAcceptLabel`** does not exist in the code; 0.4g brings it with the page it leads to.

## 2.2a — the plan gate (2027-01-02)

Research and design with plan came from two agents. The plan: 20 tasks, about 110 files with the edits, one pull request. Ratified by the planner with these rulings; a ruling outranks the design and the plan.

- **P1 — the setting** is `SITE_PURCHASE`, `on` or `off`, in `packages/env/src/site.ts`. "Read once" (G4) means one function with two callers, the site's data and the policy header: they cannot disagree.
- **P2 — the words** are read by a reader of their own, `getSitePurchase`, only when the setting is on: the site's page answer is public and would hand them out. The English defaults sit in the site's script with the setting off, like every default today: G4 is about what the server answers.
- **P3 — the day of the next charge** is the parameter `charge`, a calendar day of Kyiv. An address with both days is not ours: `until` is told.
- **P4 — the language** moves with the setting off as well, since the letters send `lang` today. The language switch drops `lang`.
- **P5 — closing during the wait** is allowed and does not take the request back; a late answer does nothing. A second press after that opens a second payment page, and the first one ends unpaid after its hour.
- **P6 — name and email** stay in memory while the page lives, across closes, like the text of the lead form, and nowhere else. A new opening chooses auto-renewal again.
- **P7 — the seed** fills a word that somebody emptied on purpose, as its first version does; the runbook says so.
- **P8 — the formats of the letters.** The design repeats two constants in `@repo/shared`. Refused: `format` in `packages/email/src/words/en.ts` and `uk.ts` takes its value from `languageFormatOf`, one line each, and nothing stands twice. Those two lines are granted; no text of a letter changes.
- **P9 — granted beyond the fence:** the additive `ORDER_CONSTANTS`, `CHECKOUT_REFUSALS` and `PURCHASE_RETURN_PARAMS` in `contracts/entities/billing/purchase`; `docs/BOUNDED-CONTEXTS.md`, the sentence of ADR-0048 that becomes false, `docs/runbooks/local-stack.md`; `apps/marketing/eslint.config.mjs` for the one file that may call `redirect`.
- **P10 — the message above the programs** stands below the first screen, so the focus brings it into view: it has to be wholly visible under the site's fixed header after it takes the focus, on a phone and on a desktop.
- **P11 — where the theme and the frame differ** (the dialog's margin on a phone, the tint of the panel) the theme wins, by the first paragraph of `step-2.2-screens.md`.
- **P12 — `nameInvalid`** keeps its text. It is untrue for a pasted control character, which nobody types.
- **P13 — no ADR, no second pull request.**

Shared with step 2.3, which runs beside: the writing of a day and an amount in `@repo/shared` under the names of the design; options of one request in `packages/api-client` are 2.3's; `order-addresses.ts` and `order-checkout.ts` are this step's. Ledger numbers SB-232 to SB-239 are this step's, from SB-240 on 2.3's.
