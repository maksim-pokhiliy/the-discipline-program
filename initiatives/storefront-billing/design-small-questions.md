# The Discipline Program: two small questions for the designer

From the planner, 2 January 2027. Neither blocks the two briefs; answer them when you have a minute.

## 1. The line height of headings in Ukrainian capitals

Your third round kept 1.1 for the whole display ramp, from the hero to `h4`, and asked us to confirm it by pixel on the build. We did, and it does not hold everywhere. The worst pair is a line with Ц, Щ or Д above a line with Ї or Й.

The number is how many blank pixel rows are left between the two lines at screen densities 1, 1.25, 1.5 and 2. Zero means the letters touch, a minus means they overlap.

| Heading      | At 1.1 (now)  | Proposed | At the proposed value |
| ------------ | ------------- | -------- | --------------------- |
| hero         | 3, 4, 3, 6    | 1.1      | the same              |
| `h1`         | 0, 2, 1, 3    | 1.15     | 2, 4, 4, 7            |
| `h2`         | 1, 0, 0, 1    | 1.15     | 3, 3, 3, 5            |
| `h3`         | 1, 1, 1, 1    | 1.15     | 2, 2, 2, 3            |
| `h4` (18 px) | 0, −1, −1, −1 | 1.2      | 2, 1, 2, 3            |

Measured in headless Chromium with the final font files. The lowest clean value is 1.18 for `h4` and 1.12 for `h1` and `h2`.

**The question:** do you accept the proposed column? If yes, please change it in the design system artifact too. If not, name your values.

## 2. Looking at a language before it is public

In the admin, the page Languages lists the languages of the site. A language that is off is not on the site at all, so the coach cannot see his translation on real pages before he turns it on. We are going to add a preview. It needs two small things drawn:

- the action "Preview" on the row of a language that is off;
- a strip on the site's pages during the preview: this language is not public yet, only you see it, and a way to leave the preview. It must not be mistaken for the site's own content.

Both in English only: the admin speaks English.
