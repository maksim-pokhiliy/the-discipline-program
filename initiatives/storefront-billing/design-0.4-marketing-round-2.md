# The Discipline Program — marketing design, round 2

> Answered by the designer's handoff on 2026-12-09: the design source is now `design-0.4.md`.

The Ukrainian storefront, final pass, and the new Offer page. Brief of 30 November 2026.

## Start here

You design the public marketing site of The Discipline Program, a CrossFit coaching product: one coach sells training programs to athletes, almost all of them in Ukraine. In October the Ukrainian storefront was drawn from an earlier brief; it sits in the canvas **The Discipline Program** with three type studies. The product has moved since: programs can carry a photo and a translation, the offer page's content is editable in the admin, and the footer gained a line. This round has two parts:

- **A. Storefront UK, final pass.** Bring the October prototype in line with what exists now and settle what it left open: the language switch, the font, the photo rules, the footer, the Ukrainian copy field by field.
- **B. The Offer page.** A new page with the seller's details and the terms of sale.

Work in the existing canvas: update the Storefront UK page in place and add the new pages beside it. The developers build from the canvas in two steps, A first, then B.

### Artifacts

| Artifact                                                                                    | Use it for                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The Discipline Program — Design System](https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) | The only source of tokens, components and voice. Read its README first.                                                                                                                                                                                                   |
| [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) (canvas)        | The October work: `Storefront UK` (interactive; frames 320, 390, 768, 1280, 1440; EN and UK) and the type studies A (Oswald + Source Sans 3), B (Sofia Sans Extra Condensed + Sofia Sans), C (Fira Sans Extra Condensed + Fira Sans). Everything in this round goes here. |
| [Athlete's Workout](https://claude.ai/artifact/HTjHVGAgGfrdFVnHeu1VNv)                      | Only for the font check in A2: a dense screen of the product app.                                                                                                                                                                                                         |

The other artifacts in the account are not part of this round: the platform prototypes, "Pending design deliverables" and "Дизайн консистентность платформы" belong to the product app, the two untitled "Design System" artifacts are empty, and the rest are other projects. The live code is the public repository `maksim-pokhiliy/the-discipline-program` (the site is `apps/marketing`).

## How the site works now

These are facts the build follows, not proposals.

- **Languages are data.** The coach adds a language in the admin: a code of two or three lowercase letters (`uk`), the name he types (`Українська`) and a place in the order; he switches it on once it is translated. English is the default and keeps today's addresses (`/storefront`); every other language that is switched on lives under its code (`/uk/storefront`). Production has English only today; Ukrainian comes next, and a third language is possible.
- **A translation is whole or nothing.** A page section the coach has not finished translating shows in English, the whole section; a program without a finished translation shows in English, the whole card. Pages that mix the two languages are normal.
- **Every word a visitor reads is text the coach edits per language**, or a number the browser formats. When the design needs a string that is not in the lists below, name it and give its English and Ukrainian text, and the field gets added. No text inside images.
- **The program card** appears on `/storefront` and in the programs preview on the home page. It holds a title (up to 200 characters), a description (plain text, up to 5,000 characters; the card shows all of it today), a list of features (none or more), one photo shared by every language (it may be missing), a featured flag (any number of programs, none included), and the price. The price is the program's active price written the way each language writes money, `1 500,00 ₴` and `₴1,500.00`, followed by its period: days, weeks, months or years, any count (`/день`, `/7 днів`, `/4 тижні`, `/3 місяці`, `/12 місяців`, `/рік`; `/day`, `/7 days`, `/4 weeks`, `/3 months`, `/12 months`, `/year`). A program without an active price shows the "Free" label: leave that case as it is, a trial gets its own design later. Programs are listed oldest first.
- **Nothing is paid on this site yet.** The card button opens the program dialog, and the dialog's main button opens the lead form. Card payment comes later, inside the product app.
- **The blog stays English.** The Ukrainian menu links to the English blog under a Ukrainian label, as the prototype does; switching the language on the blog leads to that language's home page.

## A. Storefront UK, final pass

Keep what the October prototype settled unless you find a reason to change it: the page structure (hero, programs, call to action), the photo at 3:2 across the top of the card and at 2:1 in the dialog, the orange header of a featured card, a card that falls back to English with no mark on it, the 404 and error pages, the phone drawer, and the lead form with its success and error states.

**A1. The language switch, built from data.** The switch knows only each language's code and the name the coach typed. "UA" in the prototype cannot be produced: the code is `uk`, and a "UK" label reads as the United Kingdom. There are no flags either. Redraw it from the language names (a globe icon may lead them) and show:

- one language switched on, as on production today: no switch at all, in the header or the drawer, and the header still looks complete;
- English and Українська in the desktop header and in the phone drawer;
- a third language (`pl`, "Polski") without breaking the header at 768 and 1280;
- its name for screen readers is one string ("Change language"); a visible heading over it in the drawer would be a new string.

Switching keeps the visitor on the same page in the other language: `/storefront` and `/uk/storefront`.

**A2. The font pairing, final.** Barlow and Barlow Condensed have no Cyrillic letters. The pairing you pick replaces them in the shared theme, so it changes the admin and the product app as well as this site, and athletes read the coach's workouts there, often in Ukrainian, in a dense 13 to 14 px interface. The prototype uses A. Confirm A or choose another, and:

- show it on one dense screen: a part of Athlete's Workout with Ukrainian exercise names, weights, reps and times;
- check that uppercase Й, Ї and Ґ are not clipped at the display ramp's tight line heights;
- give the two families, the weights used and the type ramp (h1 to h6, body1, body2, button, overline, caption: size, weight, line height, letter spacing), changed only where the new faces need it.

Both families must be on Google Fonts; the build hosts them itself.

**A3. The footer.** Since 16 November the copyright line ends with "Created in Ukraine.": it is how the site meets the bank's rule that it show its Ukrainian origin, so it stays visible in every language ("Створено в Україні."). The footer also gains its first link, to the Offer page (part B). Its strings are the tagline, the closing line, the copyright notice ("All rights reserved."), the origin line and the offer link's label ("Public Offer"); the year and the site name are filled in by the code. Show the Ukrainian footer at 320 and at 1440.

**A4. The photo.** The coach uploads any photo, and the admin neither crops it nor checks its proportions, so the card decides. Confirm the ratios, show a portrait photo cropped into the card, and give the minimum size to recommend to the coach (the admin shows it as a hint). The photo is planned as decorative, with no description for screen readers, because the title sits right next to it; say so if you disagree.

**A5. Cards at their limits.** A description of 600 characters (clamp it on the card and show it whole in the dialog, or keep it whole on the card: your call), a card with no features and one with eight, the longest periods above, a price of `12 000,00 ₴`, and a row where one card has no photo.

**A6. Ukrainian copy, field by field.** Start from the October strings and fill the fields that exist. The English column is what the site shows today. The page texts themselves (the hero, the call to action, the programs) are the coach's: translate the ones your frames show, nothing to list for them.

Menu

| Field                                 | English today   | Ukrainian |
| ------------------------------------- | --------------- | --------- |
| Home link                             | Home            |           |
| Programs link                         | Programs        |           |
| About link                            | About           |           |
| Blog link                             | Blog            |           |
| FAQ link                              | FAQ             |           |
| Contact link                          | Contact         |           |
| Offer link (footer)                   | Public Offer    |           |
| Menu region, for screen readers       | Main            |           |
| Open-menu button, for screen readers  | Open menu       |           |
| Close-menu button, for screen readers | Close menu      |           |
| Language switch, for screen readers   | Change language |           |

Footer

| Field                   | English today                             | Ukrainian           |
| ----------------------- | ----------------------------------------- | ------------------- |
| Tagline                 | Your Discipline Dictates Your Success     |                     |
| Closing line            | Transform your fitness through discipline |                     |
| Copyright notice        | All rights reserved.                      |                     |
| Origin line (new field) | Created in Ukraine.                       | Створено в Україні. |

Programs and the program dialog

| Field                     | English today | Ukrainian |
| ------------------------- | ------------- | --------- |
| Label in place of a price | Free          |           |
| Card button               | Learn More    |           |
| Dialog, close button      | Close         |           |
| Dialog, main button       | Get started   |           |

Lead form

| Field                      | English today                                             | Ukrainian |
| -------------------------- | --------------------------------------------------------- | --------- |
| Form title                 | Get started                                               |           |
| Before the chosen program  | You're getting:                                           |           |
| Name field                 | Name                                                      |           |
| Contact field              | Contact (phone, Telegram, email)                          |           |
| Message field              | Message (optional)                                        |           |
| Send button                | Send                                                      |           |
| Send button while sending  | Sending…                                                  |           |
| Success title              | You're all set                                            |           |
| Success message            | Thanks for your interest. We'll reach out to you shortly. |           |
| Button for another request | Send another                                              |           |
| Error message              | Something went wrong. Please try again.                   |           |
| Missing contact            | Phone, Telegram, or other contact is required             |           |

Error pages

| Field                 | English today        | Ukrainian |
| --------------------- | -------------------- | --------- |
| Not found, title      | Page not found       |           |
| Error, heading        | Error                |           |
| Error, title          | Something went wrong |           |
| Before the error code | Error ID:            |           |
| Retry button          | Try again            |           |
| Home button           | Go home              |           |

The October copy speaks to the visitor as «ти». Keep one way of address across the site, legal lines included, or say where and why it changes.

## B. The Offer page (new)

`/offer` and `/uk/offer`. The public offer is the contract a buyer accepts by paying: who sells, what is sold, how payment and the automatic renewal every period work, how to cancel and get a refund. The coach fills it in the admin, per language, in three sections:

- **Hero:** a title and a one-line subtitle; no image, no button.
- **Requisites:** a section title and rows of label and value, in the order the coach set. Typical rows: the seller (a sole proprietor's full name), the tax number (РНОКПП, ten digits), the registered address, the IBAN (29 characters), email, phone.
- **Terms:** a section title and blocks of heading and body. A body is plain text from a multi-line field: line breaks are kept and nothing else (no bold, lists or links). Typical blocks: the subject of the offer; price and payment (by card through monobank, charged again every period until cancelled); cancellation; refunds; disputes and contacts.

Rows and blocks are added in English and then translated, so the Ukrainian page shows a section in English until its translation is finished.

Draw with realistic Ukrainian text and mark nothing on the page as a placeholder; the coach replaces it all:

| Label     | Value                                         |
| --------- | --------------------------------------------- |
| Продавець | ФОП Коваленко Олександр Володимирович         |
| РНОКПП    | 3214509876                                    |
| Адреса    | 01001, м. Київ, вул. Хрещатик, буд. 22, кв. 5 |
| IBAN      | UA21 3220 0100 0002 6201 2345 6789 0          |
| Ел. пошта | coach@example.com                             |
| Телефон   | +380 67 123 45 67                             |

**B1. A reading page that still belongs to the brand.** The requisites are a list the eye can scan and a visitor can copy from: one tap copies a value, with a visible copied state. The terms are long text that is comfortable to read, with a list of contents that jumps to each block.

**B2. Trust without clutter.** Decide where the seller's name sits, and link to the About page rather than repeat it. If you want an edition date on the page ("Редакція від 1 грудня 2026"), it is a date the coach sets, not the time of the last save, which a fixed typo would move: draw it and the field gets added.

**B3. The two ways in.** The footer link on every page (A3), and one line in the program dialog. The dialog takes no payment yet, so draw two lines, both linking to the offer: the one that goes in now ("Terms of purchase: public offer") and the one the later checkout reuses word for word ("By paying, you accept the public offer").

**B4. States.** The page goes public with the build whether it is filled or not, and on production it is empty today. Draw: no requisites yet; no terms yet; nothing at all (today's production: propose what a visitor sees, a short notice, or no page and no footer link until there is content); and `/uk/offer` with a Ukrainian hero over English terms whose translation is still a draft.

**B5. Edge cases.** 320 px with the longest label, "Реєстраційний номер облікової картки платника податків", and the 29-character IBAN; a block of 600 words; twelve blocks, so the list of contents grows; a seller's name of 60 characters.

**B6. Copy.** English and Ukrainian for every string the page owns: the copy action and the copied message, the contents heading, the empty states, the two dialog lines.

## Rails for both parts

- The design system's tokens and components only: no new colours, no hex values, the dark theme, its radii and spacing, and the voice of its README (uppercase headings, no emoji, no hype).
- Reuse the site's sections and components (cards, the dialog, the lead form, content sections, the call to action): restyle them, do not invent new ones.
- Phone first at 320 and 390, then 768, 1280 and 1440, the frames the canvas already has.
- Every state a visitor can reach is drawn, as a toggle on the page like the October ones (`photoless`, `fallbackCard`) or as a frame of its own.
- Real buttons and links, the theme's focus outline, text contrast of at least 4.5:1.
- Not in this round: the checkout and payment screens, the trial card, the admin, a translated blog, search metadata.

## What to hand back

In the canvas [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po):

1. **Storefront UK**, updated in place, with A1 to A5 as toggles or frames.
2. **Offer**, a new page with the same frames, the EN and UK toggle and the B4 states.
3. **Spec**, a short page: the font pairing and its ramp, the switch rules, the photo rules (ratios, minimum size), the copy behaviour on the offer page, and the full copy table (field, English, Ukrainian) for A6 and B6 with every new string you introduced.
4. The chosen type study marked as chosen; keep the others.

Then tell the owner the canvas is ready, with a list of anything you could not settle.
