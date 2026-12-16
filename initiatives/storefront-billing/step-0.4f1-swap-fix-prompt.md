# Step 0.4f1, the second leg: the round-two fix pass (the Codex fix leg)

**Branch:** `feat/storefront-billing-fonts-cyrillic`, base `main` (read as `origin/main`), head `60e2bcc7485d6dbd85b09338e8d17519114a9586` when this file was written, clean. The second leg's eight commits (`a69135922..60e2bcc74`) are local; draft pull request #490 holds the first leg at `7a70acce9` and is not yours to touch. The independent round-two review (Opus `step-reviewer`, deep, stock, 2026-12-16; lenses ×3, refuters ×2, breaker ×1) pooled 64 candidates and reported 26, which come to eleven findings, RF-1 to RF-11; of 15 refuter verdicts 11 confirmed and 4 refuted; verdict request-changes. The reviewer ruled the buckets and the planner applied them. This file carries the fix-now set and nothing else: the carry-forwards and the deferrals are in the initiative's ledger and are not yours.

**Your duty (the step skill's Phase 5, the executor definition's round-two clause):** apply exactly the set below in ONE pass, run the battery, commit locally, and report. Push nothing, open and touch no pull request, create and switch no branch. No re-review follows: nobody reviews the fix diff, so every item carries its own proof as stated. Do not widen: a finding not in this set is not yours, even if you see it.

Editing, formatting and committing files inside the fence is this run's ordinary work: `pnpm exec prettier --write` on the Markdown and TypeScript files you changed is expected before every commit. The word "mutant" below always means the mutant campaign (a temporary edit made to prove a test goes red, restored from a content copy); nothing in this file asks you to leave files unedited.

**The rules in force.** Sacred, the standing constraints, the resource budget, the escalation grounds (fenced commands and git writes are requested with escalation up front) and rulings G1 to G9 and 10 to 18 of `initiatives/storefront-billing/step-0.4f1-swap-implement-prompt.md` (in your tree) stay as written. The fence of this pass is narrower than that file's:

- **Touch:** `packages/ui/src/__tests__/font-swap-surface.test.ts`, `packages/ui/src/test/next-font-calls.test.ts`, `packages/ui/src/test/google-fonts-family.test.ts`, `packages/mui/README.md`.
- **Mutant targets, changed only for a mutant and restored:** the six files under `packages/mui/src/fonts/science-gothic/`, `packages/mui/src/fonts/index.ts`, `packages/mui/src/fonts/font-stacks.ts`, `packages/ui/src/test/next-font-calls.ts`, `packages/ui/src/test/google-fonts-family.ts`; and the files the first campaign's driver changes and restores by itself (the loader, the stacks, the composition module, Storybook's head, the two headers, the theme's typography, a probe file it creates and removes).
- **Nothing else.** This set changes no product file: the loader, the stacks, the composition module, the font files, the theme, the components and Storybook's head are as the review found them, and it found them right. If an item seems to need a change outside the Touch list, do not make it: finish the rest and report the item `blocked` with what you measured.

**The existing cases keep their titles.** The first campaign's driver (below) matches the guard's cases by title. Tighten the assertions inside a case, or add cases; rename none.

**The reviewers' evidence** is on disk under `.feature-dev/planner-step-0.4f1-swap/round-two/` (gitignored; code there carries a `.txt` suffix): `breaker/scripts/campaign.sh.txt` defines the mutants G01 to G12 that item 1 to 3 name, `breaker/out/campaign/summary.txt` has their results. It is scratch written by other agents: read it as a source, copy nothing into the tree unread, and no file of that directory enters a commit. Everything else under `.feature-dev/planner-step-0.4f1-swap/` is the planner's: leave it.

## Facts measured at this head (the planner, on both test runners)

- sha256 of the committed files, equal to the values in the body of commit `cd0389444`:

  | Subset or file | sha256                                                             |
  | -------------- | ------------------------------------------------------------------ |
  | `latin`        | `1c069293c03919eb2ae6869c8eff44f93a99a22964161abcd170b8a6f082a028` |
  | `cyrillic`     | `94f0be591cc80e287be5ef3073e2134bc51441b34921d69790e959810f3f95e6` |
  | `latin-ext`    | `7dc4001cfc1e3aa1c1d9b6ed3d2f00f131994997e66eb2e43a1fa97cabed59a2` |
  | `cyrillic-ext` | `b73c02e1850002eec0b755f6a089515f3e96d7b858eab418020bc4ebd0cf7fdf` |
  | `vietnamese`   | `169810a758c12207ba73e69c57db2b0dc1e23577be73be913b95103786666aa7` |
  | `OFL.txt`      | `458d52d8460dc5cb0f6b84cdd7285ef84dbded64183516d156e9bc15cb6c1349` |

  `createHash` of `node:crypto` over `readFileSync` of the file gives the `latin` value under both runners.

- The option keys the reader reports for the loader, sorted: `adjustFontFallback`, `declarations`, `display`, `preload`, `src`, `variable`, `weight` for the `cyrillic`, `cyrillic-ext`, `latin-ext` and `vietnamese` calls, each with `adjustFontFallback` read as the literal `false`; `declarations`, `display`, `preload`, `src`, `variable`, `weight` for the `latin` call, which writes no `adjustFontFallback`. With `adjustFontFallback: "Times New Roman"` and `style: "italic"` added to the `latin` call the reader reports both keys and the string value.
- `fontFamilyList` gives `var(--font-base)`, `Inter`, `sans-serif` for `FONT_STACK_BASE`; `var(--font-display)`, `Science Gothic`, `sans-serif` for `FONT_STACK_DISPLAY`; `Inter`, `sans-serif` for `FONT_STACK_BASE_STANDALONE`. With the comma after `var(--font-display)` dropped it gives two entries, the first holding the variable and the quoted family together.
- `nextFontCalls` returns no call for `import type F from "next/font/local"` with `const face = F({})`, and none for `import { type Inter } from "next/font/google"` with `const base = Inter({})`; the same source with a value import returns one call bound to `face`.
- `parseGoogleFontsFamily` returns `undefined` for `:wght@400` and for the empty string.
- **The guard scans its own source.** Its last case finds either family in the working tree's source files and expects exactly the three swap files. A file name of the cut spelled in the guard (`science-gothic-…`) matches the family pattern and turns that case red. Key what you pin by subset, as `displayCallSubset` already derives it, and by the licence constant; the guard's source spells neither family in any form.

## The fix-now set

1. **RF-2 — the guard never reads the bytes of the display files, so a swap of bytes alone stays green.** `packages/ui/src/__tests__/font-swap-surface.test.ts:266-290` checks that each file is tracked and present; `:130-135` takes the subset from the file name. Green today (45 of 45): the full-width-axis latin file under the committed name (a Latin heading then sets at width 100, 66% wider); the latin bytes over another subset's file; bytes that are no font; another family's five files under these names. The step's S7 asks that a swap of one file without the others be red, and these files are now the display family. **Required:** the guard holds the sha256 of each of the five display files and of the licence text (the table above) and fails when the bytes of any of the six differ. **Mutants, each shown red in that guarantee on both runners:** the bytes of `.feature-dev/1797420113/fetch/science-gothic-full-axis/science-gothic-full-axis-latin.woff2` over the committed `latin` file; the committed `cyrillic` file's bytes over the committed `latin` file; the licence text's bytes over the committed `latin` file; one byte appended to the licence text.

2. **RF-3 — the display calls have no closed list of options.** `font-swap-surface.test.ts:345-353` denies `fallback` only, while the base call's keys are closed at `:239-241`. Green today: `adjustFontFallback: "Times New Roman"` on the `latin` call (next/font then sizes the fallback face from Times New Roman and not from Arial, against the package README and the ratified design's "exactly these options") and `style: "italic"` on a display call. **Required:** every display call writes exactly `src`, `weight`, `display`, `preload`, `variable` and `declarations`, and may write `adjustFontFallback` as its one further key; where `adjustFontFallback` is written, its value is the literal `false`. The cases that keep the adjusted fallback on exactly one call and that deny `fallback` stay. **Mutants, each shown red on both runners, one at a time:** `adjustFontFallback: "Times New Roman"` added to the `latin` call of `packages/mui/src/fonts/index.ts`; `style: "italic"` added to a display call.

3. **RF-4 — the font stacks are checked by their start, a contained name and their end.** `font-swap-surface.test.ts:408-427`. Green today, with the whole `ui` project at 373 of 373: the comma after `var(--font-display)` dropped in `packages/mui/src/fonts/font-stacks.ts:7`, which makes the declaration invalid, so that every heading sets in the text family; the same in `:6` for the text stack. **Required:** each stack is compared whole, as a list: `fontFamilyList` of a theme stack equals the role's `var(…)`, the role's family and the generic family, in that order and with nothing else; of the standalone stack, the text family and the generic family. **Mutants, each shown red in the guard on both runners:** the two dropped commas.

4. **RF-8 — two branches of the readers that no test can fail.** `packages/ui/src/test/next-font-calls.ts:108-109` leaves a type-only import out (the clause-level operand and the specifier-level operand); `packages/ui/src/test/google-fonts-family.ts:37-39` rejects a parameter with no family. Deleting either keeps the readers' tests green. **Required:** `next-font-calls.test.ts` gains a case in which a loader imported type-only at the clause and one imported type-only at the specifier are each called as a variable initializer, and no call is reported; `google-fonts-family.test.ts` gains a case in which `:wght@400` and the empty string are rejected. **Mutants, each shown red in its new case:** the clause-level operand deleted; the specifier-level operand deleted; the empty-family block deleted.

5. **RF-9 — two departures from the tests' own conventions.** `font-swap-surface.test.ts:1` imports `node:assert/strict` for the one narrowing at `:277`; no other test of the repository imports it, they narrow with `if (…) throw new Error(…)`. Use that form and drop the import. `:351` spells the option name `"fallback"` in place, where every other option and descriptor name of the file is a constant: name it.

## The package README

`packages/mui/README.md` describes what the guard holds and how the cut is made again. Bring both in line with this pass: the guard now pins the bytes of the five files and of the licence text, the closed list of options and the whole stacks; and whoever makes the cut again updates the pinned values with the files. Nothing else of the README changes.

## The battery after the pass (every heavy command inside the fence, one at a time)

- `pnpm exec vitest run --project ui --maxWorkers=2`, then `pnpm --filter @repo/ui test --maxWorkers=2`: both green.
- `pnpm exec turbo run check-types --concurrency=1` (the admin app's type-check needs `NODE_OPTIONS=--max-old-space-size=2048` inside the fence); `pnpm exec turbo run lint --concurrency=1`, with `git status` clean after it; `pnpm dep:check`; `pnpm format:check`; then the pre-push gate: `pnpm dep:check`, then `pnpm exec turbo run lint check-types --filter="...[origin/main]" --concurrency=1`.
- No build and no run of the admin or platform suites is owed: this pass changes test files of the `ui` package and one README.
- The mutants of items 1 to 4, each restored from a content copy kept under `.feature-dev/1797420113/tmp/`, with the file's sha256 equal to its value before the mutant and `git status` clean after each. Never `git checkout --` or `git restore`.
- Then the first campaign's driver as it stands, on your final commit: `python3 -B .feature-dev/1797420113/tmp/run-mutants.py --preview`, then the same without the flag, inside the fence. Each of its 42 mutants is still red in the cases its table names, and a further red case is no failure, with one exception: under its mutant 22 (the adjusted fallback moved from the `latin` call to the `cyrillic` call) the driver accepts no red case besides the composition's last-position case. So the rule of item 2 is one rule for every display call and does not say which call may leave `adjustFontFallback` out: which call keeps the fallback is the business of the two cases that already hold it. If an expectation of the driver went stale, a case was renamed or a rule was keyed too narrowly: mend the test, do not edit the driver.

## Commits

Local commits on the branch, hooks enabled, no skip flags, no attribution lines: one for the tests (`test(fonts): …`), one for the README (`docs(fonts): …`); lowercase subject, header within 100 characters, body lines within 100. The mutants and their restores leave no commit.

## Reporting

The wrapper's schema, `round_one` null. In the report: each item with the case that now holds it; each mutant with the case that went red and on which runner; for each tracked file a mutant changed, its sha256 before and after the restore; the six hashes at your final commit; the first campaign's result; the battery; the final head and that the tree is clean; that nothing was pushed. A deviation of any kind is named as one, with what you measured.
