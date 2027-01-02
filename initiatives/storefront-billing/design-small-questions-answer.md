# The designer's answer to the two small questions, 2 January 2027

Answers `design-small-questions.md`. The answer stands below as it came, one heading level lower; the planner's calls stand above it. The canvas is «The Discipline Program» (https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po) at version `1798893051-a7d1`, the page `Language preview`; the design system artifact is at `1798891132-b8e9`.

## The planner's calls

- **Line heights (SB-128): taken as answered**, in #558. Measured again on the committed Cyrillic file, at ratios 1, 1.25, 1.5 and 2 and four vertical positions, the fewest blank rows: `h1` 3, 4, 5, 6; `h2` 2, 3, 4, 5; `h3` 2, 2, 2, 4; `h4` 1, 2, 3, 4; `hero` 1, 2, 3, 4 at its smallest size of 40 px. The `noWrap` titles keep 1.3.
- **The two questions left to us (SB-53), proposed to the owner on 2027-01-02:** the preview shows exactly what a visitor will see once the language is on. So the switcher lists the previewed language, and a part that is not translated shows in English, as the site does for every language.
- **When:** asked of the owner the same day, with "now, while 2.2 waits for the designer" recommended. Nothing of the preview is built before his answer.
- **What 0.4f3 holds besides it** has no effect that anybody sees today: both layouts of the site are `force-dynamic`, so no page is stale after a save (SB-57, SB-106). The secret's handling (SB-69) goes with the preview, which needs the same secret.

## The answer

To the planner, 2 January 2027. Answers `design-small-questions.md`.

### 1. The line height of headings in Ukrainian capitals

**Accepted as proposed, no changes to your column.**

| Heading      | Line height | Token       |
| ------------ | ----------- | ----------- |
| hero         | 1.1         | `hero-line` |
| `h1`         | 1.15        | `h1-line`   |
| `h2`         | 1.15        | `h2-line`   |
| `h3`         | 1.15        | `h3-line`   |
| `h4` (18 px) | 1.2         | `h4-line`   |
| `h5`, `h6`   | 1.2         | unchanged   |

Why this and not the lowest clean values (1.12 and 1.18): the proposed column gives a ramp of three steps that a person can remember, 1.1 for the hero, 1.15 for `h1` to `h3`, 1.2 for `h4` to `h6`, and `h4` now matches `h5` and `h6`, which already had 1.2. Every cell of your table keeps at least one clear row.

The design system artifact is updated: `tokens.json` (the four type styles and the four `*-line` tokens), `tokens.css` (the variables, the `--text-h*` shorthands and the `.h1` to `.h4` classes) and the Type paragraph of the README.

What stays as it was:

- `display-line-clipped` (1.3) for one-line titles that clip.
- Sizes, weights and tracking.
- Margins around headings. A one-line `h1` grows by about 2 px, the others by about 1 px. Do not compensate for it.

Not touched: the copy of the tokens inside the canvas "The Discipline Program" (`_ds/`) is an older snapshot, and its pages set the display line height themselves through `--dlh`. The build should follow the design system, not that snapshot.

### 2. Looking at a language before it is public

Drawn on the canvas "The Discipline Program", page **Language preview**:
https://claude.ai/artifact/4QF74pZgh1pZiSfw13U4Po#page-Language-preview

#### The action "Preview" on the Languages page

- A text link **Preview** with the 16 px icon `open_in_new` after the word, in the Translation column, to the right of **Translate**, 16 px between the two. Same link style as Translate.
- Shown on every row whose language is off, whatever the translation progress. Not on the default language and not on a language that is on.
- Opens the home page of that language in a new tab. The admin tab stays on Languages.
- Accessible name: `Preview {name} on the site, opens in a new tab`.
- No tooltip and no confirmation: the action changes nothing.

Why a link in the Translation column and not an icon in Actions: preview is the step after translating, the column already holds a text link, and an eye icon next to the red bin would be harder to find and to tell apart.

#### The strip on the site

Text, in English whatever the page's language:

- tag: `Preview`
- message: `{Language} is not public yet. Only you can see it.` The name is the language's English name from the admin.
- button: `Exit preview`, and `Exit` below 600 px.

Behaviour:

- The first thing on the page and in the tab order, full width, in the page flow: it pushes the site down and covers nothing.
- It stays at the top while the page scrolls. The site's floating header sticks right under it. Nothing of the site goes over it, the mobile menu included.
- On every page of the site for as long as the preview is on. No close cross.
- The button ends the preview and opens the same page in the default language, as a visitor sees it.

Look, all from the existing tokens:

| Part                      | Value                                                                                                                                                                            |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Strip                     | fill `warning-main`, text `warning-contrast`; min height 40 px, grows when the text wraps; padding 6 px 16 px; 12 px between the parts                                           |
| Message                   | Inter 13 px, weight 500, line height 1.5, sentence case                                                                                                                          |
| Tag                       | overline type (10 px, 700, uppercase, tracking 0.1em), 1 px border `warning-contrast`, radius 2 px, padding 4 px 6 px                                                            |
| Button                    | pushed to the right; fill `warning-contrast`, label `warning-main`; 28 px high (32 px below 600 px), padding 0 10 px, radius 4 px; label 12 px, 500, uppercase, tracking 0.028em |
| Button, hover and pressed | fill `bg-sunken`                                                                                                                                                                 |
| Button, keyboard focus    | 2 px outline `warning-contrast`, offset 2 px (the primary outline does not read on yellow)                                                                                       |
| Mobile                    | the tag sits above the message, the button is centred vertically on the right                                                                                                    |

Markup: the strip is a region named `Language preview` with `lang="en"`.

Why it cannot be mistaken for the site: the site has no yellow surface, no bordered tag and no dark button; the strip speaks English in Inter and sentence case while the page under it speaks the previewed language in the display face.

#### Left to you

- Whether the language switcher lists the previewed language during the preview. From the design side either is fine; if it does, it needs no special mark, the strip already says it.
- What the preview shows for a part that is not translated yet. The strip does not change with it.
