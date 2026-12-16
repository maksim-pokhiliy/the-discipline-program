# Step 0.4f1, second leg — the final font pairing (storefront-billing P0.4f1)

Invoke the `/feature` skill with everything below as its argument (calibre: **full**) and
run its pipeline: research → design and plan (STOP at the plan gate and report to the
PLANNER session that spawned you, not the repository owner) → implement → internal review
with its one fix pass → a committed local branch. Nothing is pushed and no pull request is
opened by you or by any agent under you: the run ends on the local commit, and the planner
publishes on the owner's go-ahead. This file is skill INPUT, not a plan override; where it
pins a live-verified fact, trust it over guessing, and verify anchors against the tree.

## Mission

The first leg of this step put a pairing that carries Ukrainian into the shared theme
(pairing C: Fira Sans and Fira Sans Extra Condensed) and stopped at the owner's gate with
its pull request open as a draft, because the owner did not like how C looks. On 2026-12-16
he picked the final pairing with the designer: **Inter for text, Science Gothic at width 50
for headings** (`design-0.4.md`, "Round 3"). This leg swaps C for it on the same branch,
so the admin, the platform, the marketing site and Storybook change together once more.

It is more than two family names. Science Gothic is one variable family with a width axis
(50 to 200, default 100), and the headings use its narrowest setting. How that width
reaches the page is the centre of this leg (S2).

One branch, these deliverables:

1. Inter as the text family, Science Gothic at width 50 as the display family, in the
   loader of `packages/mui/src/fonts/`, with the Latin and Cyrillic subsets preloaded (and
   the subset that holds the hryvnia sign, if the gate rules so under S4).
2. The display family loaded from width-50 font files kept in the repository, with its
   licence text.
3. The titles that clip on one line at line height 1.3.
4. Storybook on the same pairing.
5. The swap guard rewritten for the new shape, still red on a half swap; the READMEs true.
6. The proof: the preload weight and the fallback faces from the build, the clipped titles
   and the heading lines by pixel.

Not yours: any size, weight or letter spacing of the ramp; any component's layout, however
the wider faces sit in it (report it, S6); the marketing header's padding steps and the
language button (0.4f2); anything of the site's localization; the choice of the pairing.

## Read before planning

- `initiatives/storefront-billing/design-0.4.md`: "Round 3 (2026-12-16)" near the top, and
  the round-3 handoff at the end of the file ("Part 1" and "What F changes in the build").
  It is the spec. The canvas itself is not yours to open.
- `initiatives/storefront-billing/step-0.4f1-gate.md` (what the first leg delivered and
  proved, and the owner's checklist) and `step-0.4f1-prompt.md` (its rulings R2 to R7 still
  hold where this file does not replace them).
- `initiatives/storefront-billing/deferred.md` rows SB-118 to SB-121.
- `packages/mui/src/fonts/**`, `packages/mui/src/theme/typography.ts`,
  `packages/mui/README.md`, the package's `package.json` exports.
- `packages/ui/src/__tests__/font-swap-surface.test.ts` whole, its helper
  `packages/ui/src/test/font-family-list.ts`, and
  `packages/ui/src/__tests__/display-line-height-floor.test.tsx`.
- `packages/ui/src/components/page-header.tsx` with its test;
  `apps/admin/src/lib/components/admin-header/admin-header.tsx` with its test.
- `apps/storybook/.storybook/**`, `apps/storybook/README.md`.
- The three root layouts that apply `fontVariables`; each app's `next.config.*` (what it
  transpiles) and `turbo.json` (what a build's inputs are).
- In the installed `next` (16.2.6), under `dist/compiled/@next/font/dist/`: `google/loader.js`,
  `google/get-font-axes.js`, `google/get-fallback-font-override-metrics.js`, and the whole
  of `local/`.
- `.dependency-cruiser.*`, `packages/eslint-config/**`, `.husky/*`.
- `~/.claude/skills/_shared/rules.md` (the manifesto).

## Live-verified facts (read on 2026-12-16; the tree at `7a70acce9`)

- **The loader today.** `packages/mui/src/fonts/index.ts` imports `Fira_Sans` and
  `Fira_Sans_Extra_Condensed` from `next/font/google`: subsets `latin` and `cyrillic`,
  `display: "swap"`, weights 300 to 700 bound to `--font-base` and 600 to 800 bound to
  `--font-display`; it exports `fontBase`, `fontDisplay`, `fontVariables`. The family names
  are in `fonts/font-stacks.ts` (`FONT_FAMILY_BASE`, `FONT_FAMILY_DISPLAY` and three
  stacks). A grep for `fira` in tracked files outside `initiatives/` hits those two files
  and `apps/storybook/.storybook/preview-head.html`, and nothing else.
- **The family is also set directly in six places**, each as `var(--font-display)`:
  `apps/platform/src/modules/dashboard/components/dashboard-empty-state.tsx` (lines 88 and
  137), `apps/platform/src/modules/plan-timetable/components/day-row.tsx:90`,
  `apps/platform/src/modules/plan-timetable/components/week-navigation.tsx:50`,
  `packages/ui/src/components/batch-action-bar/batch-action-bar.tsx:58`,
  `packages/ui/src/components/row-kind-badge/row-kind-badge.tsx:39`. The theme's seven
  display variants (`hero`, `h1` to `h6`) read `FONT_STACK_DISPLAY`.
- **Line heights today.** `DISPLAY_LINE_HEIGHT = 1.1` in `typography.ts` (`hero`, `h1` to
  `h4`); `h5` and `h6` at 1.2. `CLIPPED_TITLE_LINE_HEIGHT = 1.2` in `page-header.tsx` (the
  title, line 68, and the editable title's input, line 59) and in `admin-header.tsx` (line
  62); `page-header.test.tsx` and `admin-header.test.tsx` hold the same number as a string.
- **The font data of the installed `next`.** Inter: a variable family (axes `opsz` 14 to 32
  and `wght` 100 to 900), subsets `cyrillic`, `cyrillic-ext`, `greek`, `greek-ext`, `latin`,
  `latin-ext`, `vietnamese`. Science Gothic: a variable family (axes `CTRS`, `slnt`, `wdth`
  50 to 200 with default 100, `wght` 100 to 900), subsets `cyrillic`, `cyrillic-ext`,
  `latin`, `latin-ext`, `vietnamese`.
- **The Google loader cannot pin the width.** It takes `axes` only with the weight left out
  or `"variable"`, and asks Google for the whole range of every axis named
  (`get-font-axes.js`). The face then arrives declared `font-stretch: 50% 200%`, and an
  element sets at width 100, about 60% wider than the design, unless it asks for
  `font-stretch: 50%` itself.
- **Google Fonts serves the width-50 cut.** Asked on 2026-12-16 with a Chrome user agent
  for `css2?family=Science+Gothic:wdth,wght@50,100..900`, it returns faces declared
  `font-stretch: 50%` and `font-weight: 100 900`, one file per subset: `latin` 40,840 bytes,
  `cyrillic` 19,388, `latin-ext` 38,996, `cyrillic-ext` 15,932, `vietnamese` 14,116. Asking
  for `600..800` returns the same files under a narrower declared range. The whole width
  axis (`wdth,wght@50..200,100..900`) is `latin` 95,680 bytes, `cyrillic` 45,232,
  `latin-ext` 94,660, `cyrillic-ext` 37,392. Inter (`wght@100..900`): `latin` 48,368,
  `cyrillic` 18,780, `latin-ext` 85,164, `cyrillic-ext` 25,988.
- **The hryvnia sign** (U+20B4) is inside the `unicode-range` of `latin-ext` and of
  `cyrillic-ext` in both families, and of neither `latin` nor `cyrillic`.
- **Fallback metrics.** `next/dist/server/capsize-font-metrics.json` holds `inter` and no
  `scienceGothic`: for Science Gothic the Google loader logs "Failed to find font override
  values" and sizes no fallback face. `next/font/local` computes the fallback from the font
  file (`local/get-fallback-metrics-from-font-file.js`).
- **The local loader.** One call takes one or several `src` files and writes one
  `@font-face` per file; `declarations` adds descriptors to every face of the call (any but
  `src`, `font-display`, `font-weight`, `font-style`; a `font-family` there replaces the
  generated family name); `preload` is one flag for the call.
- **The licence.** Science Gothic is under the SIL Open Font License 1.1 ("Copyright 2024
  Font Detective LLC"), with no reserved font name
  (`github.com/google/fonts`, `ofl/sciencegothic/OFL.txt`).
- **Name collisions (SB-118).** Outside the three swap files no scanned source holds
  `Inter` as a whole word or `Science Gothic`; the one hit for the former is
  `docs/adr/0027-*.md`, and the guard does not scan Markdown.
- **The first leg's numbers.** Preloaded per route: 16 files, 199,092 bytes. Emitted: 56
  files, 712,600 bytes.

## Rulings this leg is built on (planner 2026-12-16)

- **S1 — the text family.** Inter through `next/font/google`, as the variable family it is:
  no weight list (one file per subset carries 100 to 900; the theme uses 300 to 700), no
  extra axis, subsets `latin` and `cyrillic`, `display: "swap"`, the variable `--font-base`
  unchanged.
- **S2 — the display family is the width-50 cut, loaded from files in the repository.**
  Science Gothic's width-50 files as Google serves them, fetched once, committed under
  `packages/mui/src/fonts/` with the OFL text beside them, and loaded through
  `next/font/local` bound to `--font-display`. The request that produced the files and the
  date go into the package README, so the cut can be made again. Rationale: about 81 KB
  less preloaded on every page of three apps; no `font-stretch` to carry, and to forget, at
  thirteen uses; a fallback face sized from the real file. Bring the mechanism to the gate
  with a proof on the installed `next`, and show that it holds all of these:
  - every existing use keeps reading what it reads: one `--font-display`, no change in the
    six direct uses or in the theme's variants, and no `font-stretch` anywhere;
  - `latin` and `cyrillic` are preloaded, with the one subset S4 may add, and the other
    subsets load on demand by `unicode-range`, as the Google loader does it, or you say
    what is given up and why;
  - weights 600, 700 and 800 set as real weights, never synthesized;
  - `display: swap`, and an adjusted fallback face whose values you show from the build;
  - the family name in `font-stacks.ts` still names something a browser can match, or the
    stack says what it now is (the global error page reads the standalone stack);
  - a build needs no network for this family and no new dependency or tool in the
    repository.
    If the research shows the local route cannot hold one of these, stop at the gate with the
    evidence and the cost of the other route: the Google loader with `axes: ["wdth"]` and
    `font-stretch: 50%` supplied from one shared source to every use.
- **S3 — line heights.** The floor of 1.1 stays, and so do `h5` and `h6` at 1.2. The titles
  that clip go from 1.2 to 1.3: the page header's title, its editable input, the admin
  header's title; their tests follow. Rationale (the designer's measurement in Chrome):
  Ukrainian is clean from 1.14, accented Latin capitals from 1.25 at 36 px and 1.23 at
  22 px.
- **S4 — the hryvnia sign.** Say at the gate which family sets a price on the storefront
  card, in the program dialog and in the admin, and what it costs to preload the subset
  that holds the sign for that family with the files of S1 and S2. Recommend; the planner
  rules. The ruling fixes the preloaded subsets of each family: `latin` and `cyrillic`, and
  for the family that sets prices one more subset if the gate adds it. That list, per
  family, is what S1, S2 and the guard of S7 hold.
- **S5 — Storybook.** It shows the same pairing at the same width. Bring to the gate
  whether its head asks Google for the pinned width (`Science+Gothic:wdth,wght@50,600..800`,
  whose face is declared at width 50) or serves the repository's files, and show by
  measurement in the built Storybook that a heading sets at width 50.
- **S6 — nothing else moves.** F sets wider than C and than Barlow: the hero at 800 is 18%
  wider than C in Ukrainian and 29% wider than Barlow Condensed in English, headings at 700
  are 6% and 17% wider, Inter is 6 to 9% wider than Fira with a larger x-height. No
  component gets a new size, spacing or wrap in this leg. Report every place your research
  or your build shows visibly breaking (a hero that takes another line, a row that wraps, a
  label that no longer fits), with its file and line; do not fix it.
- **S7 — the swap surface and its guard.** State at the gate the closed list of files that
  name either family after this leg (the loader, `font-stacks.ts`, Storybook's head, and
  what S2 adds). `font-swap-surface.test.ts` is rewritten for the new shape and keeps every
  guarantee it has: exactly two roles, each bound to its variable and loaded once; each
  family preloading exactly the subsets the gate ruled under S4 and no other;
  `display: "swap"`; Storybook on the same two
  families; no source outside the surface names either; a swap of one file without the
  others is red. It stays green on both runners (`--project ui` and the ui package's own
  script, which resolve different jsdom versions). If your mechanism binds more than two
  font variables, SB-119's third blind spot is live: pin what `fontVariables` joins.
- **S8 — no new string, no new dependency.** The lockfile and `pnpm-workspace.yaml` do not
  change.
- **S9 — the branch.** `feat/storefront-billing-fonts-cyrillic` already holds the first leg
  and is published as draft pull request #490 at `7a70acce9`. Work on it as it stands when
  you start (the planner merged `main` into it locally, which brought initiative docs
  only): new commits on top, no other branch, nothing amended, rebased or forced. The diff
  of this leg, for your internal review, starts at the HEAD you were given; the commits
  below it were reviewed twice.

## Scope fence

- **Touch:** `packages/mui/src/fonts/**` (the font files and the licence text included),
  `packages/mui/README.md`, an export of `packages/mui/package.json` if S2 needs one;
  `packages/ui/src/__tests__/font-swap-surface.test.ts` and
  `packages/ui/src/test/font-family-list.ts`; `packages/ui/src/components/page-header.tsx`
  and its test; `apps/admin/src/lib/components/admin-header/admin-header.tsx` and its test;
  `apps/storybook/.storybook/**` and `apps/storybook/README.md`; a story description that
  names a face. A direct consumer of a granted change (an importing test, a barrel) may
  change with it, recorded as a `fence` deviation in your report. A build setting of an app
  or of `turbo.json` only if the local files need it: bring it to the gate first.
- **Do NOT touch:** `packages/mui/src/theme/**` and the six files that set the display
  family directly (they change only on the other route of S2, and only after the gate rules
  it); the three root layouts; any other component, module or route; `packages/api-server/**`,
  `packages/contracts/**`, `prisma/**`; `.github/**`, lockfiles, `pnpm-workspace.yaml`;
  `initiatives/**`, `CLAUDE.md`, `docs/**`; any `.env*` file.
- **Secrets.** Never read `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`;
  never print an env value.

## Sacred (charter)

The iOS wire contract · production data (this leg touches no data) · dep-cruiser context
rules (`@repo/ui` imports no contracts; what it may import from `@repo/mui` is as the first
leg left it).

## Acceptance gates (verify yourself at your final HEAD)

- Vitest, fenced, one at a time: `--project ui`, `--project admin`, `--project platform`,
  each with `--maxWorkers=2`; then `pnpm --filter @repo/ui test --maxWorkers=2`.
- `pnpm check-types`, `pnpm lint` on the clean committed tree, `pnpm dep:check`,
  `pnpm format:check`; then the pre-push gate of this repository: `pnpm dep:check`, then
  `pnpm exec turbo run lint check-types --filter="...[origin/main]" --concurrency=1`.
- The three apps and Storybook build, fenced, one at a time.
- **From the marketing build:** the font files preloaded per route, by count and bytes,
  beside the first leg's 16 files and 199,092 bytes; the emitted font files; for each
  family the `@font-face` rules with their declared weight range and `unicode-range`, with
  the Cyrillic block (U+0400 to U+04FF) and U+20B4 each covered by a face of both families;
  the fallback face of each family with its overrides. Say how each number was taken.
- **By pixel, in headless Chromium, on built output** (the first leg's second review round
  took such a proof on the built Storybook and the built admin; SB-120 has its numbers).
  The clipped titles at 1.3: no ink above the line box for «Їжа й ґрунт: йога щодня» and
  for É, Å, Ś, Ż, at 36 px and at 22 px, at device pixel ratios 1, 1.25, 1.5 and 2. The
  heading lines at 1.1: a line of Ц, Щ, Д above a line of Ї, Й keeps at least one blank
  pixel row at the hero's 68 px and at `h1` to `h4`, at the same ratios. The width: a 36 px
  heading sets at the width-50 cut and not at width 100. Bring to the gate how the proof is
  taken. A static server for built output on a spare loopback port (not 4710 to 4713, not 5432) is allowed for it, inside the fence, killed when the proof is taken, with a line
  that shows nothing listens on the port afterwards. No `next dev`.
- Grep gates: no `fira` (case-insensitive) in tracked files outside `initiatives/`; `Inter`
  as a family name and `Science Gothic` only in the files of S7's list and in prose
  (READMEs, the licence text).
- Tests that must exist, each shown red under a named mutant: the guard's guarantees of S7,
  one mutant each (a family renamed in one swap file only; a subset outside the ruled list
  preloaded, and a ruled one dropped;
  `display` changed; a role's variable renamed; Storybook asking for another family or
  another width); the three clipped titles at 1.3 (mutant: one back to 1.2); the floor test
  still red with `h1` at 1.
- The branch's own changes against `main` hold no file under `initiatives/`, no `CLAUDE.md`,
  no `.feature-dev/`.
- Propose in your final report the owner's hand checklist for F (where, then what to see;
  about twelve items), starting from the first leg's list in `step-0.4f1-gate.md` and
  adding what F changes for the eye: the home and storefront heroes, which may take one
  more line; the densest screens of the platform and the admin in Inter; a first load with
  an empty cache (whether a heading jumps when the font arrives, and the hryvnia sign).

## Standing constraints

- The repository is PUBLIC: no secrets, no athlete data, no production rows in any committed
  file. The font files and the licence text are public and are committed.
- The network: fetching the font files and the licence text from Google's servers and from
  `github.com/google/fonts` once is allowed; nothing of the project is sent anywhere.
- No comments in code; delete comments in regions you edit.
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's
  palette; no px dimensions in flex or card sizing.
- Commitlint: lowercase subject, body lines at most 100 characters, long bodies through
  `git commit -F`; never `--no-verify`; no signatures or attribution lines anywhere; no
  Cyrillic in any command that contains `git commit` or `gh pr` (a Ukrainian test string
  lives in a file, never in a command line).
- You push nothing and open no pull request.
- The implement agents write and you commit each checkpoint they leave before your next
  spawn, then re-verify file presence after every subagent round; you never write code
  yourself to have something to commit. Nothing of value sits uncommitted while any subagent
  may still be alive. When you have nothing to do but wait for a sub-agent, end your turn
  with a one-line interim report (branch, HEAD, dirty or clean, which sub-agent runs); the
  planner resumes you, and that pause is never the end of the run.
- Each helper returns its whole report as its last message, never as a report file.
- Resource fence (WSL): every heavy command inside `systemd-run --user --scope -q
--slice=heavy.slice -p MemoryMax=3G -p MemorySwapMax=1G -- <cmd>`, builds with
  `NODE_OPTIONS=--max-old-space-size=2048` in the caller's environment, vitest
  `--maxWorkers=2` on the command line, turbo `--concurrency=1`, one heavy command at a
  time, `SKIP_ENV_VALIDATION=1` on test and build commands. The run is stock: no cap on your
  internal fan-out beyond the skill's own.
- This leg needs no database. The owner's local stack is not yours: never touch the
  container `tdp-platform-db` or the ports 4710 to 4713 and 5432.
- End every turn declaring where you left the tree (branch, clean or dirty, last commit).

## Plan-gate report

Bring, each with your recommendation and never as an option list: the loader as it will
read (the calls in prose and as declarations only) and the mechanism of S2 with its proof
and the six constraints answered one by one; the font files (names, bytes, where they
live, the request that made them) and the licence file; the hryvnia answer of S4; the
Storybook head of S5; the closed list of S7 and the guard's describe blocks with their
mutants; how each number of the build proof and each pixel proof is taken; every place
that may visibly break under the wider faces (file and line, no fix); anything in this
file the tree contradicts. The artifacts carry no code: paths, signatures, strings and
criteria in prose, a declaration at most.
