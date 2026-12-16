# The Discipline Program — marketing design, round 3

The final font pairing, and three small gaps the build found. Brief of 16 December 2026, from the planner. It follows your round-2 handoff of 9 December (`initiatives/storefront-billing/design-0.4.md` in the repository holds it verbatim, with the rulings made on it).

## Start here

Nothing of round 2 is reopened: the switch, the footer, the photo rules, the offer page and the copy tables stand as you handed them over. This round has one real question and a short list.

- **Part 1, the font pairing.** The owner still does not like how pairing C looks, and he comes to you with this file to pick the final one. C is built and waits on a branch; nothing ships to production before the pick. The build measured a few things your handoff could only compute, and they change what the next pairing has to be checked for.
- **Part 2, three strings no field holds.** The round-2 brief asked you to name every string a visitor reads. It missed three places where the site still shows English text written in code. That was the brief's gap, not yours.
- **Part 3, corrections to the record**, so the Spec page and the design system say what was built.

### Artifacts

| Artifact                                                                                    | State                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [The Discipline Program](https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) (canvas)        | At version `1796820831-cdb9`, unchanged since your handoff. The `Font check` page has the `pairing` tweak (C, A). Everything in this round goes here.                        |
| [The Discipline Program — Design System](https://claude.ai/artifact/VwXhudhz2kyoCSuA7bD1bQ) | Still names Barlow, with display line heights of 0.95 and 1 (`project/tokens/fonts.css`, `project/tokens/typography.css`). It gets the final pairing at the end (Part 1).    |
| The repository, `maksim-pokhiliy/the-discipline-program` (public)                           | Pairing C as built is on the branch `feat/storefront-billing-fonts-cyrillic` (pull request 490, a draft): `packages/mui/src/fonts/`, `packages/mui/src/theme/typography.ts`. |

## Part 1. The font pairing, final

The owner said of C: «всё круто, но шрифт не нравится». He has not said what he dislikes. Ask him that first, then propose; do not guess his taste from this file.

### What a candidate must meet

These are facts of the build, not preferences.

- **Both families on Google Fonts.** The build loads them through `next/font/google` and hosts the files itself. One family used for both roles is allowed.
- **All of Ukrainian in the family's `cyrillic` subset**, Ґ ґ Є є І і Ї ї included, drawn with Ukrainian letterforms by default (pairing B failed on this).
- **The hryvnia sign (U+20B4) somewhere in the family.** Which subset file holds it no longer decides anything (see Part 3), but say where it sits: if it is in the `cyrillic` file, it arrives with the first paint; otherwise it can flash in a fallback face on a cold load of a page with prices, as it does with Fira.
- **The weights the theme uses:** body 300, 400, 500, 600, 700; display 600, 700, 800 (800 is the hero only). If a candidate lacks one, name the weight that stands in, per variant.
- **It changes three apps, not one.** The theme is shared: the admin and the product app take the same pairing, and athletes read the coach's workouts there in Ukrainian in a dense 13 to 14 px interface.
- Your own criteria from the October studies stand: capitals close to Barlow Condensed's height and width, tabular figures.

Static or variable does not matter to the code. For the page weight it does: the build preloads one file per weight and subset, 16 files and 199 KB on every page with Fira (eight weights, the `latin` and `cyrillic` subsets), the same as Barlow had. A variable family ships one file per subset. A candidate that needs more files than that is a cost to name, not a ban.

### What the build measured on pairing C

The ramp as built (`typography.ts` on the branch): hero `clamp(40px, 5.5vw, 68px)`, weight 800; h1 36 px; h2 28 px; h3 22 px; h4 18 px, all at line height 1.1; h5 16 px and h6 14 px at 1.2; the body variants unchanged. The two titles that clip (`noWrap`), the page header's h1 and the admin top bar's h3, are at 1.2, as you specified.

- **1.2 is not enough for a title that clips.** Measured by pixel in Chromium on Linux, on the built Storybook and admin: at 1.2 the tops of Й and Ї still lose a sub-pixel strip. The 36 px title is clean from 1.25, the 22 px title from 1.22. The cause: Fira Sans Extra Condensed 700 has a content area of exactly 1.2 em, Chromium rounds the ascent up, and hinting snaps the top of the glyph up. Accented Latin capitals clip the same way. Not measured on Windows, macOS or Firefox.
- So a line height equal to the face's content area does not protect a clipped line. For the final pairing, give the value for clipped titles with headroom above the content area, at both sizes. The developers verify it by pixel on the build and report back.
- The 1.1 floor for the display variants is built as you specified. It was not tested by pixel, and the hero has not been looked at in a browser yet; the owner checks on his own screen that heading lines do not touch.

### What to produce

1. **The candidates on the `Font check` page**, as values of the `pairing` tweak beside C and A, so the owner compares them on the same screens: the dense Athlete's Workout session at 13 to 15 px, the Й / Ї / Ґ check, the ramp. Show each on the Storefront UK header and hero as well; the owner judges the look there. Three or four candidates that differ in character are enough.
2. **After his pick**, for the chosen pairing:
   - the two families and the weights, with any stand-in weight named;
   - where the hryvnia sign sits, and whether the family is variable;
   - the ramp, changed only where the new faces need it: the floor for the display variants (1.1 today), the line height for the two clipped titles at 36 px and 22 px, with headroom;
   - the width from which the language button shows its name (1200 px today) and the header's fit between 900 and 1000 px with the Ukrainian menu; both came from Fira's metrics. The switch is built in the next step: your numbers go into it when that step is planned if they are in by then, and with the font swap otherwise.
3. **The chosen study marked as chosen** on the canvas, the others kept, with the reason each lost.
4. **The design system artifact brought to the final pairing:** the families and weights in `project/tokens/fonts.css`, the families and the display line heights in `project/tokens/typography.css`. While there: its `--h1-*` values are the code's `hero` variant (the clamp, weight 800); the code's h1 is 36 px at weight 700.

The swap in code is three files and is the developers'; nothing for you there.

## Part 2. Three strings no field holds

For each: confirm or change the behaviour, and give the English and the Ukrainian text. The proposed Ukrainian is a placeholder in your voice rule («ти», infinitive on buttons), yours to correct.

**2.1 The page loading state.** While a page's data loads, the site shows a row under the header: a 20 px spinner and the words "Loading page..." in body1, centered, at least 20% of the viewport tall. The words are English text in code. Proposed: keep the spinner and drop the visible words; the spinner's name for screen readers comes from one new string. If you want visible words, say so and it is the same string.

| String        | English  | Ukrainian (proposed) |
| ------------- | -------- | -------------------- |
| Loading label | Loading… | Завантаження…        |

**2.2 The contact page's form, missing fields.** The form on `/contact` and `/uk/contact` (name, contact, program, message; not the lead form in the program dialog) shows a line under a required field left empty. The lead form already has its one such string, the missing contact («Вкажи телефон, Telegram або інший контакт»), and the contact page will reuse it. Two have no field:

| String           | English today       | Ukrainian (proposed) |
| ---------------- | ------------------- | -------------------- |
| Name is empty    | Name is required    | Вкажи ім’я           |
| Message is empty | Message is required | Напиши повідомлення  |

The other words of that form (its labels, the send button, the success and error texts) are fields the coach translates with the rest of the page; nothing to list for them.

**2.3 The offer page's hero with no edition date.** The owner ruled the edition date optional: the coach picks it with a date picker, and the line renders only while a date is set. The canvas always shows it. Add the hero without the line to the Offer page's states, so the spacing under the subtitle is drawn and not guessed.

Decided without you, for the record (say so if one is wrong for the design):

- The X button of the program dialog and of the lead form is named for screen readers by the section's existing close label («Закрити»); no new string.
- A form whose request fails shows the form's own error text («Щось пішло не так. Спробуй ще раз.»), never the server's English message.
- The form fields stop accepting input at their limits (name and contact 100 characters, message 2,000), so no "too long" message exists. If you want a counter on the message field, draw it.

## Part 3. Corrections to the record

Your handoff could not have known these; the Spec page should carry them.

- **The subsets.** The handoff asked for four subsets, because in Fira the hryvnia sign is in the `cyrillic-ext` file. Measured in the installed `next`: the `subsets` option only chooses which files are preloaded; every subset the family has is emitted and the browser loads it on demand by `unicode-range`. In Fira the sign is in `latin-ext` as well. The build preloads `latin` and `cyrillic` and nothing else; four would have doubled the preloaded files on every page of the three apps.
- **The clipped titles** at 1.2, as measured above.
- **The edition date is optional** (2.3).

## What to hand back

In the canvas: the `Font check` page with the candidates and then the chosen one, the Storefront UK page with the loading state if you change it, the Offer page with the dateless hero, and the Spec page with the final ramp, its measurements and the three corrections. In the design system artifact: the tokens of the final pairing.

Then a short handoff note for the planner, as in round 2: the pairing and its numbers (item 2 of Part 1), the strings of Part 2 with their final text, and anything you could not settle.
