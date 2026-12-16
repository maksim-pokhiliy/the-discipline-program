# Design 0.4: the marketing storefront in Ukrainian and the offer page

The design source for steps 0.4f and 0.4g. It holds the designer's two handoffs, each kept as written: round 2 (received 2026-12-09) below the rulings, and round 3 (received 2026-12-16), which made the font pairing final and added three strings, at the end. The owner's rulings and the planner's calls stand above both. Where round 3 replaces a line of round 2, that line carries a note in square brackets, and the copy tables and the schema table of round 2 carry round 3's rows. The canvas is «The Discipline Program» (https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) at version `1797416778-d4e3`; the design system artifact (https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) is at `1797416690-83a9`. This file supersedes the briefs (`design-0.4-marketing-round-2.md`, `design-0.4-marketing-round-3.md`), `design-0.4-marketing-storefront-uk.md` and `design-0.4-marketing-offer.md`.

## Rulings on the handoff (2026-12-09)

- **No switch with one language enabled:** accepted by the owner.
- **The product photo is decorative** (`<img alt="">` beside the title): accepted by the owner.
- **The edition date** (`offer:hero.effectiveDate`): a date the coach picks freely in the admin with a date picker, never the last save (owner: «дадим ему поле с пикером даты, пусть ставит любую»). It is optional, since the owner framed it as «если понадобится»: the hero's edition line renders only while a date is set, and the page's live rule does not depend on it. This answers the handoff's question whether the date is required.
- **The blog's switch leads to the chosen language's home page:** kept as designed (owner 2026-12-09: «по блогу сейчас оставляем как есть»), revisited after the payments roadmap (SB-116). Every page that exists in both languages keeps the page and its query on switching; the blog exists only in English (`/uk/blog` is not a route), so there is no same page to land on.
- **The dialog line on the home page's programs preview:** planner's lean for the 0.4g spec: `home:storefront` gets the same two fields, as it already duplicates the four grid labels, so each section keeps bringing its own labels when it falls back to English. Settled in the 0.4g spec.
- **The font pairing is provisional and stays off production:** 0.4f1 builds pairing C (Fira Sans Extra Condensed + Fira Sans) and keeps the later swap to the files the handoff lists. Owner 2026-12-09: «шрифт не должен уйти дальше девелопмент хоста до тех пор, пока мы с дизайнером не выберем окончательно», so 0.4f1's pull request stays open as a draft and is merged only with the final pairing (it has no Vercel preview: Vercel builds nothing from this repository since 2026-11-30, so the owner looks at the fonts on the local stack), and Ukrainian is not enabled on production before that.
- **The subsets are a preload choice, and two are preloaded** (planner, the 0.4f1 plan gate, 2026-12-09; amends the handoff's "Subsets `latin`, `latin-ext`, `cyrillic`, `cyrillic-ext`" and its reason). Measured in the installed `next` 16.2.6: the `subsets` option only marks which files are preloaded; every subset of the family is emitted and served by `unicode-range`. Google's CSS for Fira Sans covers the hryvnia sign (U+20B4) in `cyrillic-ext` and in `latin-ext`, and the whole Ukrainian alphabet in `cyrillic`. So the sign renders in the loaded face whatever the list says, and four subsets would only double the preloaded files on every route of the three apps (16 to 32). The loader preloads `latin` and `cyrillic`; the other subsets load on demand.
- **0.4f is three steps** (owner 2026-12-09): 0.4f1 the fonts, 0.4f2 the site in two languages (the handoff's 0.4f list), 0.4f3 the preview of a disabled language and the revalidation. The A5 card and dialog changes go to 0.4g with the photo.
- **The Ukrainian chrome copy is seeded** (owner 2026-12-09: «украинские подписи нужно будет засеять»): the copy tables below, with the English values of the new and missing fields, are written to dev and production when 0.4f2 is delivered, `uk` created disabled.
- **The offer's text (SB-115):** the coach owns and edits it in the admin. The planner drafted a template (`offer-terms-template.md`) and seeds it into `offer:terms` on dev and production before 0.4g is delivered there (owner 2026-12-09); the canvas's terms stay sample text.

## Round 3 (2026-12-16): what it decided and what the planner ruled

The designer's handoff is at the end of this file. The planner checked it the same day against the canvas, the design system artifact, the fonts branch at `7a70acce9` and the installed `next` 16.2.6.

- **The pairing is final: F, Inter for text and Science Gothic at width 50 for headings.** The owner picked it with the designer on 2026-12-16. It replaces pairing C on 0.4f1's branch before that branch merges. Text weights 300 to 700, heading weights 600, 700 and 800; the sizes, weights and letter spacing of the ramp stay.
- **Line heights.** The display floor stays 1.1. A title that clips on one line (the page header's title and its editable input, the admin top bar's title) goes from 1.2 to 1.3. The developers confirm both by pixel on the build. **On the build (2026-12-16):** the clipped titles hold at 1.3; the floor does not hold at `h4` and is on the edge at `h1` and `h2`. The measurement and the proposed values (hero 1.1, `h1` to `h3` 1.15, `h4` 1.2) are in `step-0.4f1-gate.md`, open with the owner.
- **The display family is loaded from width-50 files kept in the repository, not through the Google loader** (planner; the handoff leaves the choice to the developers, "What F changes in the build", item 5). Measured on 2026-12-16:
  - Google Fonts serves the cut itself. Asked for `Science Gothic:wdth,wght@50,100..900`, it returns faces declared at `font-stretch: 50%` with the weight still variable: `latin` is 40,840 bytes and `cyrillic` 19,388. The whole width axis, which is all `next/font/google` can ask for, is 95,680 and 45,232. With Inter (`latin` 48,368, `cyrillic` 18,780) a page preloads about 127 KB instead of 208 KB; pairing C preloads 199 KB.
  - With the local files no element needs `font-stretch`. Through the Google loader every use of the display family needs it (seven theme variants and six direct uses today), and a use that forgets it sets about 60% wider.
  - The installed `next` holds no fallback metrics for Science Gothic (`capsize-font-metrics.json` has `inter` and no `scienceGothic`), so the Google loader would log an error and size no fallback face for it; the handoff's item 4 assumed one sized from the default width. `next/font/local` computes the fallback from the file.
  - The licence allows it: SIL OFL 1.1 with no reserved font name. The licence text is committed beside the files.
  - How the subsets keep loading on demand (ruled at the swap's plan gate, 2026-12-16; `step-0.4f1-gate.md`): one `next/font/local` call per subset file, each bound to a variable of its own, and one CSS rule beside the loader that composes `--font-display` from the five, the Latin one last. A family name declared on a call does not reach the call's variable under Turbopack, and the name `next` generates for a call is documented nowhere, so nothing is built on a shared name.
  - Corrected at that gate: the byte counts above are a Chrome user agent's. The committed files are what Google serves next/font's own user agent (`latin` 40,904 bytes, `cyrillic` 19,392, `cyrillic-ext` 15,936; Inter `latin` 48,260, `cyrillic` 18,540); they carry no width axis at all; and the display family has 22 uses, not thirteen.
- **The hryvnia sign** is in `latin-ext` and `cyrillic-ext` of both families (confirmed in Google's CSS), not in `cyrillic`. Ruled at the same gate: the display family's `cyrillic-ext` is preloaded (15,936 bytes; the sign resolves from it, since the composition lists it before `latin-ext`), so a page preloads five files, about 143 KB. Inter's is not: only the admin's price field draws the sign in Inter, and its `latin-ext` is 85 KB.
- **The header (A1, built in 0.4f2).** The nav links have 16 px of side padding from 900 px and 32 px from 1200 px; the code has 32 px at every width (`nav-link-button.tsx`). The language button shows the name from 1280 px, not 1200, and the accessible name switches at the same width. Without the name the button is 72 px wide. The name never wraps and is cut with an ellipsis at 104 px; the list and the accessible name carry it whole.
- **Three new strings, placed as the designer proposed:** `site:navigation.loadingLabel`, `contact:form.nameRequiredMessage`, `contact:form.messageRequiredMessage` (in the copy tables below). The loading state is the 20 px spinner alone, in a status region named by the label; the spinner keeps turning under `prefers-reduced-motion`. A missing contact on the contact page reuses `site:leadForm.contactRequiredMessage`.
- **A counter on the message field of both forms** (the designer's addition): from 1,800 characters the helper line shows the count and the limit, "1 950 / 2 000", digits only, grouped for the page's language, so it needs no string. A paste over the limit is cut by the field at the limit, as in the canvas prototype, and the counter then stands at "2 000 / 2 000": the full counter is the only sign of the cut.
- **The offer's hero with no edition date** (0.4g): the edition line is absent and nothing takes its place.
- **Not measured by the designer:** Firefox, Safari, and Windows and macOS text rendering; the canvas pages were not rendered. The owner's look on the local stack covers his own screen.

---

# Design round 2: handoff to the planner

Storefront UK final pass and the Offer page. Answers `initiatives/storefront-billing/design-0.4-marketing-round-2.md`.
Written 2026-12-09 by the designer (Claude on claude.ai); second version, the same day. Repository read at `e33b83e`.

## Status

The canvas is ready at version `1796820831-cdb9`, published 2026-12-09, with no comments on it. Every item of the brief, A1 to A6 and B1 to B6, is drawn or answered.

The owner reviewed it on 2026-11-30 and accepted everything except the font pairing: «всё круто, но шрифт не нравится. пока оставляем так, он не блокирует разработку, но на днях вернусь и выберем новый». He has not picked a replacement yet. So 0.4f and 0.4g can start from the canvas as it is, with the pairing treated as provisional (see "The font is provisional").

### Changed on 2026-12-09, after the owner's answers

If you read the first version of this file, these are the only differences. The canvas pages Storefront UK, Offer and Spec were republished with them.

- **The switch on phones.** The owner asked for a globe button beside the menu button. The switch is now one button in the header at every width, and the drawer holds no switch (A1 below).
- **FAQ in the menu** is «Часті питання», not «Питання». The owner left the choice to the designer.
- **The offer's text.** The owner's answer on the sample terms: «этот текст тренер сможет менять самостоятельно». The coach edits the text himself in the admin; the canvas text stays sample text. This bears on SB-115.

## Where things are

Canvas: [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po). Each state is a tweak on its page (the Tweaks panel), not a separate frame.

| Page                                                                                  | File in the canvas              | What it holds                                                                                                      | Tweaks                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Storefront UK](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po#page-Storefront-UK) | `project/Storefront UK.dc.html` | Part A, updated in place. The bar above the frame switches between the storefront, the 404 page and the error page | `frame` (fluid, 320, 390, 768, 1280, 1440), `languages` (en / en, uk / en, uk, pl), `fallbackCard`, `photo` (landscape, portrait), `photoless`, `cardLimits`, `offerPage` (live, empty), `offerLine` (now, checkout), `leadResult` (success, error) |
| [Offer](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po#page-Offer)                 | `project/Offer.dc.html`         | Part B                                                                                                             | `frame`, `languages`, `content` (filled, no requisites, no terms, uk terms in draft, empty (production today)), `limits`, `copyResult` (success, error)                                                                                             |
| [Spec](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po#page-Spec)                   | `project/Spec.dc.html`          | The full written spec: type ramp and measurements, switch rules, photo rules, offer behaviour, the copy table      | none                                                                                                                                                                                                                                                |
| [Font check](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po#page-Font-check)       | `project/Font check.dc.html`    | A2: an Athlete's Workout session in Ukrainian at 13 to 15 px, the Й/Ї/Ґ checks, the ramp                           | `pairing` (C, A)                                                                                                                                                                                                                                    |
| Type studies A, B, C                                                                  | `project/type-*.dc.html`        | October's studies. C is marked chosen, A and B carry the reason they were not                                      | none                                                                                                                                                                                                                                                |

`project/spec-0.4-uk-storefront.md` is October's spec. It now opens with a note that the Spec page supersedes it where they differ.

This file carries every decision and every string. The Spec page adds the measurements behind them; the prototypes show the layout and the interaction.

## The font is provisional

[Round 3: superseded. The pairing is final (F): see "Round 3" above and the round-3 handoff at the end. What follows is what 0.4f1 was first built on.]

The canvas uses pairing C: Fira Sans Extra Condensed (display) and Fira Sans (body). The designer chose it over October's A by measuring the font files; the owner does not like how it looks and will choose another with the designer. Build 0.4f with C and keep the later swap small.

What changes when the pairing changes:

- `packages/mui/src/fonts/index.ts`: the two `next/font/google` families and their subsets.
- The five literal fallbacks that name Barlow today: `packages/mui/src/theme/typography.ts:21-22`, `packages/mui/src/theme/components/toggle-button.ts:5`, `packages/ui/src/components/form-section/form-section.tsx:11`, `packages/ui/src/components/form-pill/form-pill.tsx:12`, `packages/ui/src/components/error-pages/global-error-page-content.tsx:10`. Name no family anywhere else.
- Possibly the display line heights and the width at which the language button shows its name (1200 px), since both come from Fira's metrics. The designer re-measures them for the new pairing.

What holds whatever the pairing:

- Weights as Barlow loads them today: body 300, 400, 500, 600, 700; display 600, 700, 800.
- Subsets `latin`, `latin-ext`, `cyrillic`, `cyrillic-ext`. In Fira the hryvnia sign (U+20B4) is in the `cyrillic-ext` file; without that subset every price sets ₴ in a fallback face.
- No display variant below line height 1.1. Today hero is 0.95 and h1 to h3 are 1; all four become 1.1. Below that, the tails of Д, Ц, Щ on one line touch the breve of Й and the dots of Ї on the next. h4 (1.1), h5 and h6 (1.2) and every body variant stay as they are. No size, weight or letter spacing changes.
- A heading that clips (`noWrap`) cuts off whatever rises above its line box, so the two that do it need line height 1.2: `packages/ui/src/components/page-header.tsx:61` (h1) and `apps/admin/src/lib/components/admin-header/admin-header.tsx:60` (h3).

Why not A or B, in case the question comes back: A (Oswald + Source Sans 3) sets capitals 16% taller and wider than Barlow Condensed at the same size, has no weight 800 and no tabular figures. B (Sofia Sans) has no hryvnia sign in any subset and draws Bulgarian letterforms on Ukrainian text by default.

## Part A: what the brief asked and what was decided

**A1, the language switch.** Built from the enabled languages only: the code for the URL, `hreflang` and `lang`, the typed name as the only visible text. No codes, no flags.

- One language enabled: no switch at all. The header is the logo and the centered nav, as today.
- Otherwise the switch is one button in the header at every width. The drawer holds the nav only.
- From 900 px: a button at the right of the header, styled like the nav pill, with a globe icon, the current language's name (from 1200 px only) [Round 3: from 1280 px] and a chevron. It opens a list of the language names; the current one has a check and `aria-current="true"`. The pattern is a disclosure: `aria-expanded` and `aria-controls` on the button, real links in the list, Escape or a click outside closes it.
- Below 900 px: a globe icon button to the left of the menu button, 4 px apart, in the menu button's own style (`IconButton`, large, primary). It opens the same list, anchored to its right edge, with the same disclosure pattern. Opening the drawer closes the list. The owner decided this on 2026-12-09: most buyers are Ukrainian and English is the default, so the other language has to be one tap away on a phone. No new string is needed.
- Accessible name of the button: `languageSwitchLabel` below 1200 px; from 1200 px, `languageSwitchLabel` + ": " + the current name, so the name contains the visible text. [Round 3: 1280 px in both places.]
- A third language (`pl`, Polski) changes nothing in the header at 768 or 1280: the button stays as wide as it was and the list gets one row longer. This is why the names are not set inline: beside the Ukrainian nav there is room for one name at 900 px, not for two or three.
- Switching keeps the page and its query (`/storefront?program=…` to `/uk/storefront?program=…`). On the blog it leads to that language's home page, as the brief ruled.

**A2, the font.** See above. The dense-screen check, the Й/Ї/Ґ check and the ramp are on the Font check page.

**A3, the footer.** Row 1: logo and tagline on the left, the footer links on the right; the first link is the offer, labelled by `site:navigation.offer`, with `aria-current="page"` on the offer page. Row 2: "© {year} {siteName}. {rightsLabel} {originLabel}" on the left, `subcopy` on the right. `originLabel` is a new field that replaces the hard-coded "Created in Ukraine." (SB-97); it sits in its own non-wrapping span and is never dropped. Below 900 px both rows stack and center. The offer link is rendered only while the offer page is live (part B, B4).

**A4, the photo.** Ratios confirmed: 3:2 on the card, 2:1 in the dialog, `object-fit: cover`. The crop is `object-position: 50% 30%`, so a portrait photo keeps heads and hands. Minimum to recommend: 1200 × 800 px (the widest card and the dialog photo are 552 CSS px, 1104 device px at 2×). Admin hint: "Landscape 3:2, at least 1200 × 800 px. Portrait photos are cropped to their upper middle." Decorative is agreed, with one correction to October's markup: use `<img alt="">`, not a `div` with `role="img"` and an empty label.

**A5, cards at their limits.**

- Description: the card clamps it at 4 lines with an ellipsis; the dialog shows all of it with line breaks kept (`white-space: pre-line`).
- The dialog's description becomes body1 in sentence case. October drew it as an uppercase display heading, which does not hold at 600 characters, let alone 5,000.
- No features: no list. Eight features: the list grows and the row stretches, so the buttons stay aligned.
- Long price and period ("12 000,00 ₴ /12 місяців"): the period wraps under the price.
- A card without a photo omits the photo block and keeps the row's height.
- A card that falls back to English carries `lang="en"`; its price and period still follow the page's locale.
- Contrast fix: on the featured (orange) header the period was drawn at 70% opacity, 3.4:1. It is now `primary.contrastText` at full strength, 5.5:1.

**A6, the copy.** The table at the end. The way of address is «ти» in every interface string, the two offer lines included; buttons use the infinitive (Надіслати, Закрити). The offer's terms are the coach's contract and speak in the third person (Продавець, Покупець), so «ви» appears nowhere.

## Part B: the Offer page

**Structure (B1, B2).**

- Hero, left aligned: h1 title, h4 subtitle, then an edition line in body2, for example "Редакція від 1 грудня 2026 р." / "Effective December 1, 2026". With no hero title the h1 falls back to `site:navigation.offer`.
- Requisites, on the paper surface: h2 title, then a `<dl>` of rows in the coach's order. From 600 px a row is label, value, copy button; below 600 px the label sits above the value and the button spans both lines. Values use tabular figures and `overflow-wrap: anywhere`.
- The seller's name stays where the coach put it, as the first requisite row; the hero does not repeat it. Under the list, one link to the About page.
- Terms: h2 title; each block is an h3 heading (h4 style) and paragraphs. Every line break in a body starts a paragraph; nothing else is rendered. The reading column is at most 640 px.

**Copying a value (B1).**

- Each row has an icon button named "{copyLabel} {row label}", for example "Копіювати IBAN".
- Success: the icon becomes a check, `copiedLabel` shows beside the button for 2 seconds, and a polite live region announces it once.
- Failure (the clipboard refused): an error icon, `copyFailedLabel`, and the value is selected so the visitor can copy it by hand.
- What is copied: a value made only of Latin capitals, digits, spaces and a leading plus (IBAN, tax number, phone) is copied without its spaces, which bank apps accept. The prototype's test is `/^\+?[A-Z0-9 ]+$/` plus at least one digit. Every other value is copied as written.

**Contents (B1).**

- From 900 px: a sticky column on the left (240 px) with the overline `contentsLabel` and each block heading as a link. The block in view is marked and carries `aria-current="location"`.
- Below 900 px: a collapsed accordion above the blocks, built on a real `button` with `aria-expanded`.
- A jump scrolls the block to 96 px below the top, clear of the header, and moves focus to its heading. With twelve blocks the list only grows; the sticky column scrolls by itself.

**States (B4).** The brief asked for a proposal for the empty page. The proposal is one rule:

- The offer page is live when the requisites have at least one row or the terms have at least one block.
- While it is not live (production today), `/offer` and `/uk/offer` answer 404, and the footer link and the dialog line are not rendered. The page appears by itself the day the coach fills it.
- No requisites: that section is omitted. No terms: that section and the contents are omitted. Nothing says "coming soon", so the page owns no empty-state strings.
- A section whose translation is a draft shows in English, whole, with `lang="en"`, its own labels included: a Ukrainian hero and requisites over English terms headed "Contents".

**The two dialog lines (B3).** Under the dialog's buttons, centered, 13 px, `text.secondary`, underlined; the whole line is the link to the offer. `offerNoticeLabel` goes in now and `offerAcceptLabel` is what the 2.1 checkout reuses word for word. Each is one whole string, never a sentence assembled around a link: Ukrainian changes the case of the noun between the two («публічна оферта», «публічну оферту»). The line shows only while the terms have at least one block, since it promises the terms.

**Edge cases (B5).** All under the `limits` tweak: the 54-character label and the 29-character IBAN at 320 px, a 600-word block, twelve blocks, a 60-character seller name.

## Schema changes the steps need

New fields. Each needs an English value on production before Ukrainian is switched on, for the reason SB-114 gives.

| Field                                                          | Kind                            | Why                                                                                                                  |
| -------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `site:footer.originLabel`                                      | text per language               | Replaces the hard-coded origin line (SB-97)                                                                          |
| `storefront:grid.offerNoticeLabel`                             | text per language               | The dialog line now                                                                                                  |
| `storefront:grid.offerAcceptLabel`                             | text per language               | The dialog line the checkout reuses                                                                                  |
| `offer:hero.effectiveLabel`                                    | text per language               | The word before the edition date                                                                                     |
| `offer:hero.effectiveDate`                                     | a date, shared by all languages | Set by the coach, not the last save; formatted with `Intl.DateTimeFormat`, `dateStyle: "long"`, in the page's locale |
| `offer:requisites.copyLabel`, `copiedLabel`, `copyFailedLabel` | text per language               | The copy action and its two results                                                                                  |
| `offer:requisites.aboutLinkLabel`                              | text per language               | The link to the About page                                                                                           |
| `offer:terms.contentsLabel`                                    | text per language               | The contents heading                                                                                                 |
| `site:navigation.loadingLabel`                                 | text per language               | The name of the page loading state (round 3)                                                                         |
| `contact:form.nameRequiredMessage`, `messageRequiredMessage`   | text per language               | The contact page form's two required-field lines (round 3)                                                           |

The designer placed each string in the section that shows it, so a section that falls back to English brings its own English labels. Two things for the planner to rule:

- The home page's programs preview opens the same program dialog from its own section (`home:storefront`, which already duplicates the four grid labels). The canvas draws the dialog line on the storefront only. Either the home section gets the same two fields, or the dialog reads them from `storefront:grid` on both pages.
- Whether the edition date is required once the page is live. The canvas always shows it.

## Copy (A6, B6)

"new" marks a field from the table above. The Ukrainian values for `freeLabel`, `cardActionLabel`, `modalDismissLabel` and `modalActionLabel` apply to `home:storefront` as well (SB-114). The English column is what the brief listed as shown today.

### Menu

| Field                                 | English         | Ukrainian       |               |
| ------------------------------------- | --------------- | --------------- | ------------- |
| `site:navigation.home`                | Home            | Головна         |               |
| `site:navigation.storefront`          | Programs        | Програми        |               |
| `site:navigation.about`               | About           | Про нас         |               |
| `site:navigation.blog`                | Blog            | Блог            |               |
| `site:navigation.faq`                 | FAQ             | Часті питання   |               |
| `site:navigation.contact`             | Contact         | Контакти        |               |
| `site:navigation.offer`               | Public Offer    | Публічна оферта |               |
| `site:navigation.navigationLabel`     | Main            | Головне меню    |               |
| `site:navigation.openMenuLabel`       | Open menu       | Відкрити меню   |               |
| `site:navigation.closeMenuLabel`      | Close menu      | Закрити меню    |               |
| `site:navigation.languageSwitchLabel` | Change language | Змінити мову    |               |
| `site:navigation.loadingLabel`        | Loading…        | Завантаження…   | new (round 3) |

### Footer

| Field                     | English                                   | Ukrainian                           |             |
| ------------------------- | ----------------------------------------- | ----------------------------------- | ----------- |
| `site:footer.tagline`     | Your Discipline Dictates Your Success     | Твоя дисципліна визначає твій успіх |             |
| `site:footer.subcopy`     | Transform your fitness through discipline | Зміни свою форму завдяки дисципліні |             |
| `site:footer.rightsLabel` | All rights reserved.                      | Усі права захищено.                 |             |
| `site:footer.originLabel` | Created in Ukraine.                       | Створено в Україні.                 | new (brief) |

### Programs and the program dialog

| Field                               | English                                | Ukrainian                              |     |
| ----------------------------------- | -------------------------------------- | -------------------------------------- | --- |
| `storefront:grid.freeLabel`         | Free                                   | Безкоштовно                            |     |
| `storefront:grid.cardActionLabel`   | Learn More                             | Детальніше                             |     |
| `storefront:grid.modalDismissLabel` | Close                                  | Закрити                                |     |
| `storefront:grid.modalActionLabel`  | Get started                            | Почати                                 |     |
| `storefront:grid.offerNoticeLabel`  | Terms of purchase: public offer        | Умови покупки: публічна оферта         | new |
| `storefront:grid.offerAcceptLabel`  | By paying, you accept the public offer | Оплачуючи, ти приймаєш публічну оферту | new |

### Lead form

| Field                                  | English                                                   | Ukrainian                                                   |     |
| -------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------- | --- |
| `site:leadForm.title`                  | Get started                                               | Почнімо                                                     |     |
| `site:leadForm.productPrefix`          | You're getting:                                           | Ти обираєш:                                                 |     |
| `site:leadForm.nameLabel`              | Name                                                      | Ім’я                                                        |     |
| `site:leadForm.contactLabel`           | Contact (phone, Telegram, email)                          | Контакт (телефон, Telegram, email)                          |     |
| `site:leadForm.messageLabel`           | Message (optional)                                        | Повідомлення (необов’язково)                                |     |
| `site:leadForm.submitLabel`            | Send                                                      | Надіслати                                                   |     |
| `site:leadForm.sendingLabel`           | Sending…                                                  | Надсилаємо…                                                 |     |
| `site:leadForm.successTitle`           | You're all set                                            | Заявку отримано                                             |     |
| `site:leadForm.successMessage`         | Thanks for your interest. We'll reach out to you shortly. | Дякуємо за інтерес. Ми зв’яжемося з тобою найближчим часом. |     |
| `site:leadForm.sendAnotherLabel`       | Send another                                              | Надіслати ще одну                                           |     |
| `site:leadForm.errorMessage`           | Something went wrong. Please try again.                   | Щось пішло не так. Спробуй ще раз.                          |     |
| `site:leadForm.contactRequiredMessage` | Phone, Telegram, or other contact is required             | Вкажи телефон, Telegram або інший контакт                   |     |

### Error pages

| Field                       | English              | Ukrainian            |     |
| --------------------------- | -------------------- | -------------------- | --- |
| `site:errors.notFoundTitle` | Page not found       | Сторінку не знайдено |     |
| `site:errors.errorGlyph`    | Error                | Помилка              |     |
| `site:errors.errorTitle`    | Something went wrong | Щось пішло не так    |     |
| `site:errors.errorIdLabel`  | Error ID:            | Код помилки:         |     |
| `site:errors.retryLabel`    | Try again            | Спробувати ще раз    |     |
| `site:errors.homeLabel`     | Go home              | На головну           |     |

### Contact page form

| Field                                 | English             | Ukrainian           |               |
| ------------------------------------- | ------------------- | ------------------- | ------------- |
| `contact:form.nameRequiredMessage`    | Name is required    | Вкажи ім’я          | new (round 3) |
| `contact:form.messageRequiredMessage` | Message is required | Напиши повідомлення | new (round 3) |

The missing contact on this form reuses `site:leadForm.contactRequiredMessage`.

### Offer page

| Field                              | English          | Ukrainian             |     |
| ---------------------------------- | ---------------- | --------------------- | --- |
| `offer:hero.effectiveLabel`        | Effective {date} | Редакція від {date}   | new |
| `offer:requisites.copyLabel`       | Copy             | Копіювати             | new |
| `offer:requisites.copiedLabel`     | Copied           | Скопійовано           | new |
| `offer:requisites.copyFailedLabel` | Couldn't copy    | Не вдалося скопіювати | new |
| `offer:requisites.aboutLinkLabel`  | About the coach  | Про тренера           | new |
| `offer:terms.contentsLabel`        | Contents         | Зміст                 | new |

Not strings: the year and the site name in the copyright, prices and periods (`Intl`, `narrowSymbol`, SB-18), the edition date, the language names. The page texts in the frames (hero, grid title, call to action, programs) are sample translations of the coach's content, not copy to ship.

## How this maps onto 0.4f and 0.4g

A suggestion; the plan's split already fits.

- **0.4f:** the switch (A1), the fonts and the line heights (A2, SB-50), the chrome strings with their Ukrainian (menu, footer with `originLabel`, lead form, error pages), the four grid labels (SB-114), `lang="en"` on sections and cards that fall back.
- **0.4g:** the offer page with its fields, the footer link and the dialog line under the live rule, the photo rules (A4), prices and periods per locale.
- The card and dialog changes of A5 (the 4-line clamp, the dialog description in body1, the featured period's contrast) are independent of both; they fit whichever step first touches `ProductCard` and `ProductModal`.

## Open with the owner

Only the font pairing: pending his choice with the designer, and not blocking, as above. [Round 3: picked on 2026-12-16, pairing F.]

Settled on 2026-12-09:

- **The switch on phones:** the globe button beside the menu button (A1). The owner's decision.
- **FAQ in the menu:** «Часті питання». It is the usual Ukrainian name for the page, where «Питання» alone can read as "ask a question". It fits beside the logo and the language button from 900 px.
- **The offer's text:** the requisites and terms in the canvas, the English seller name included, are sample text, and the coach edits the text himself in the admin (the owner's words are quoted under Status). The designer drafted no contract.

The four calls the brief made on its own (no switch with one language, the blog's switch leads home, a decorative photo, a coach-set edition date) are kept as designed.

## What was not checked

- The designer did not render the canvas in a browser: the canvas's own rules forbid it without the owner asking. The prototype's logic was run headless across the tweak combinations and both languages. The owner looked at the canvas on 2026-11-30; nobody has looked at the phone globe button added on 2026-12-09.
- Contrast was computed from the tokens, not measured on screen. Every text pairing the two pages use is at least 4.5:1.
- The header widths behind A1 were computed from Fira's metrics. A new pairing needs them computed again. [Round 3: measured in Chrome with Inter, the round-3 handoff, Part 1 (d).]
- File paths and line numbers were verified at `e33b83e`.

---

# Design round 3: handoff to the planner (final)

Answers `design-0.4-marketing-round-3-brief.md` of 2026-12-16. Written the same day by the designer (Claude on claude.ai); it replaces the interim note. Repository read at `main` `1ca91ea1` and the fonts branch at `7a70acce`.

## Status

- **Part 1: final.** The owner picked **F: Science Gothic at width 50 for headings, Inter for text** on 2026-12-16. His ruling that the font stays on the development host until the final pick is now met from the design side.
- **Part 2: final.** Unchanged since the interim note.
- **Part 3: recorded** on the Spec page.
- Canvas at version `1797416778-d4e3`, design system at `1797416690-83a9`.

## Part 1: the pairing and its numbers

**(a) Families and weights.** No weight needs a stand-in.

| Role     | Family                   | Weights                 | CSS variable     |
| -------- | ------------------------ | ----------------------- | ---------------- |
| Text     | Inter                    | 300, 400, 500, 600, 700 | `--font-base`    |
| Headings | Science Gothic, width 50 | 600, 700, 800           | `--font-display` |

Both are variable families on Google Fonts, and both are in the font data of `next` 16.2.6. Inter: `wght` 100 to 900. Science Gothic: `wght` 100 to 900, `wdth` 50 to 200 (default 100), and `CTRS` and `slnt`, which stay at their defaults.

**(b) The hryvnia sign** is in `latin-ext` and `cyrillic-ext` of both families, not in `cyrillic`. The cold-load flash on pages with prices stays as with Fira. Preloading Science Gothic's `latin-ext` would end it for prices at 95 KB on every page; the designer would leave it. With `latin` and `cyrillic` preloaded: 4 files, 208 KB (Science Gothic 96 + 45, Inter 48 + 19). Today: 16 files, 199 KB.

**(c) The ramp.** Sizes, weights and letter spacing stay as on the branch.

- Display floor: **1.1 stays.** Worst case (a line of Ц, Щ, Д above Ї, Й) leaves 1 to 8 device pixels at every size from the hero's 68 px to h4's 18 px, at pixel ratios 1, 1.25, 1.5 and 2. At 1.05 the lines touch.
- Titles that clip: **1.3, at 36 px and at 22 px.** Ukrainian is clean from 1.14 in four hinting modes and four pixel ratios; accented Latin capitals (É, Å, Ś, Ż) from 1.25 at 36 px and 1.23 at 22 px. 1.3 leaves about 3 px above Ї at 36 px and 2 px at 22 px.
- New: every display variant carries `font-stretch: 50%` (see the build notes).

**(d) The header.** Laid out in Chrome with Inter and the Ukrainian menu (logo 64 px, 16 px page padding).

- Nav link padding: **16 px from 900 px, 32 px from 1200 px.** The code has 32 px at every width (`nav-link-button.tsx`, `px: 4`); with it the Ukrainian nav is an 846 px pill that covers the logo by 53 px at 900 px and clears only from about 1040 px.
- The language button shows the name **from 1280 px.** Below that it is the globe and chevron, 72 px wide.

| Width | Pill | Logo to pill | Pill to button | Button            |
| ----- | ---- | ------------ | -------------- | ----------------- |
| 900   | 654  | 43           | 35             | 72                |
| 960   | 654  | 73           | 65             | 72                |
| 1000  | 654  | 93           | 85             | 72                |
| 1199  | 654  | 193          | 185            | 72                |
| 1200  | 846  | 97           | 89             | 72                |
| 1280  | 846  | 137          | 27             | 174, «УКРАЇНСЬКА» |
| 1440  | 846  | 217          | 107            | 174               |

- The name in the button does not wrap and is cut with an ellipsis at 104 px, so a longer name the coach types cannot reach the pill. The list and the accessible name carry it whole.
- The English menu has more room at every width (pill 509 and 701 px).

**(e) The canvas.** F is the default of the `pairing` tweak on Font check, Storefront UK and Offer, and has its own study page, marked as chosen. The others stay under the tweak. Why each lost:

- C, Fira: the owner does not like its look. It also touches at 1.1 and needs 1.3 for clipped titles.
- D, IBM Plex Sans: not picked, no reason given. No weight 800, the widest headings, floor 1.15.
- E, TikTok Sans: not picked, no reason given. The lightest headings.
- G, Ubuntu Sans: not picked, no reason given. The closest to C, floor 1.15.
- A and B: as in round 2.

**(f) The design system artifact.**

- `project/tokens/fonts.css`: Inter and Science Gothic with their weights. It asks Google for Science Gothic at width 50 only.
- `project/tokens/typography.css`: the families, `--font-display-stretch: 50%`, display line heights 1.1 (h1 to h4) and 1.2 (h5, h6), and `--display-line-clipped: 1.3`.
- `--h1-*` is now the code's h1: 36 px, 700, 1.1, −0.01em. The hero has its own tokens, `--hero-*`: `clamp(40px, 5.5vw, 68px)`, 800, 1.1, −0.02em.
- The three type cards under `project/guidelines/` and the README's type paragraphs follow.
- Left as they were: `project/_source/mui/` and `project/design_handoff_mui_theme/` still name Barlow, and the Typography component has no `hero` variant.

## What F changes in the build

It is more than two family names.

1. **The loader.** Science Gothic needs `axes: ["wdth"]`. `next` accepts `axes` only with `weight` left out or set to `variable`, so the list `["600", "700", "800"]` goes for the display role. It then asks Google for the whole ranges (`wdth,wght@50..200,100..900`): the face comes declared at `font-stretch: 50% 200%`, and the loader cannot pin it to 50.
2. **`font-stretch: 50%` at every use of the display family.** Without it a heading sets at width 100, about 60% wider (492 px against 307 for a 36 px heading in Chrome). That is the seven variants in `typography.ts` and the six direct uses of `var(--font-display)` in five files:

   - `apps/platform/src/modules/dashboard/components/dashboard-empty-state.tsx` (lines 88 and 137)
   - `apps/platform/src/modules/plan-timetable/components/day-row.tsx`
   - `apps/platform/src/modules/plan-timetable/components/week-navigation.tsx`
   - `packages/ui/src/components/batch-action-bar/batch-action-bar.tsx`
   - `packages/ui/src/components/row-kind-badge/row-kind-badge.tsx`

   Storybook's `preview-head.html` names the family and loads its stylesheet, so it changes too.

3. **`font-swap-surface.test.ts`.** Its constants expect a weight list for each role and a `Family:wght@600;700;800` stylesheet in Storybook's head. The display role no longer fits either.
4. **The fallback face.** `next` sizes the fallback for a Google family from its default width, so the hero may shift when Science Gothic arrives on a cold load. To check on the build.
5. **An alternative to weigh:** a width-50 cut of Science Gothic through `next/font/local`. About 60 KB preloaded for the display role instead of 141, no `font-stretch` anywhere, and a fallback sized from the real file. The cost is font files in the repository and a test built around the Google loader. The design is the same either way; the canvas pages use such a cut.

For the owner's eye, since F sets wider than what is on screen today:

- The hero at 800 is 29% wider than Barlow Condensed in English and 18% wider than C in Ukrainian. A hero title can take one more line.
- Headings at 700 are 17% wider than Barlow Condensed, 6% wider than C.
- Inter is 14% wider than Barlow and 6 to 9% wider than Fira, with a larger x-height. Dense rows in the product app and the admin wrap sooner.

## Part 2: the three strings, final

| Field (proposed name)                 | English             | Ukrainian           |
| ------------------------------------- | ------------------- | ------------------- |
| `site:navigation.loadingLabel`        | Loading…            | Завантаження…       |
| `contact:form.nameRequiredMessage`    | Name is required    | Вкажи ім’я          |
| `contact:form.messageRequiredMessage` | Message is required | Напиши повідомлення |

- **2.1, loading.** The 20 px spinner stays, the visible words go. The row is a status region named by the loading label. The spinner keeps turning under `prefers-reduced-motion`.
- **2.2, the contact form.** A required field left empty shows its line under the field, as in the lead form. The missing contact reuses `site:leadForm.contactRequiredMessage`.
- **A counter on the message field.** From 1,800 characters the helper line shows "1 950 / 2 000": numbers only, formatted for the page's language, so no string.
- **2.3, the offer's hero with no date.** The edition line is absent and nothing takes its place.

## Part 3 and the corrections

On the Spec page: section 2 is final, section 3 carries the header as measured, section 10 lists the round.

- The subsets (two preloaded), the clipped titles and the optional edition date are recorded.
- The header numbers of round 2 and of the interim note are replaced by the table above. Round 2 computed the Ukrainian nav in C as 346 px of text; it is 408 px, and 462 px in Inter. The globe button is 72 px wide, not 56.

## Not settled, or not done

- Measured in Chrome on Linux only. Firefox, Safari, and Windows and macOS text rendering are not measured. The developers confirm the clipped titles by pixel at 1.3.
- The designer did not render the canvas pages; the fonts were measured on separate test pages.
- The design system's stylesheet asks Google for the width pinned at 50. The designer's workspace cannot reach Google Fonts, so that request is not tested. What is tested, in Chrome with local files: a face declared at `font-stretch: 50%` sets at width 50 whether or not the element asks for it.
- Whether to load Science Gothic through the Google loader or as a local cut (item 5) is the developers' call.
