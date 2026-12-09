# Step 0.4f1 — fonts that carry Ukrainian (storefront-billing P0.4f1)

Invoke the `/feature` skill with everything below as its argument (calibre: **full**) and
run its pipeline: research → design and plan (STOP at the plan gate and report to the
PLANNER session that spawned you, not the repository owner) → implement → internal review
with its one fix pass → a committed local branch. Nothing is pushed and no pull request is
opened by you or by any agent under you: the run ends on the local commit, and the planner
publishes on the owner's go-ahead. This file is skill INPUT, not a plan override; where it
pins a live-verified fact, trust it over guessing, and verify anchors against the tree.

## Mission

The marketing site gets a Ukrainian version in the next step (0.4f2). The shared theme
loads Barlow and Barlow Condensed, and neither has a Cyrillic glyph (SB-50): Ukrainian text
and the hryvnia sign fall into a system font on every app. The designer measured three
pairings and picked one; this step puts it into the shared theme, so the admin, the
platform, the marketing site and Storybook change fonts together.

The pairing is provisional. The owner does not like how it looks and will pick another with
the designer; this step's pull request stays open on its preview until he does, and the
final pairing lands on this same branch. So the second deliverable is as important as the
first: after this step a change of pairing touches the loader, one place that names the
fallback families, and Storybook's font link, and nothing else.

One delivery branch, these deliverables:

1. Pairing C in `packages/mui/src/fonts/index.ts`: Fira Sans (body) and Fira Sans Extra
   Condensed (display), with the weights loaded today and four subsets.
2. The display line heights the Cyrillic letterforms need, and the two clipped headings.
3. No font family named outside the theme's own font files: every place that names Barlow
   today reads the theme or one shared constant.
4. Storybook loads the same pairing; the READMEs and the two story descriptions that name
   Barlow say what is true.
5. Tests that pin the line-height floor and the swap surface.

Not yours: anything of the marketing site's localization (routing, the language switch,
strings: 0.4f2); any size, weight, letter spacing or colour in the theme; any component's
layout; the choice of the pairing.

## Read before planning

- `initiatives/storefront-billing/design-0.4.md`: "Rulings on the handoff" at the top, then
  the section "The font is provisional" whole, and A2. It is the spec.
- `initiatives/storefront-billing/deferred.md` row SB-50.
- `packages/mui/src/fonts/index.ts`, `packages/mui/src/theme/typography.ts`,
  `packages/mui/src/theme/components/toggle-button.ts`, `packages/mui/README.md`, the
  package's `package.json` exports.
- `packages/ui/src/components/form-section/form-section.tsx`,
  `packages/ui/src/components/form-pill/form-pill.tsx`,
  `packages/ui/src/components/error-pages/global-error-page-content.tsx` (and who renders
  it: each app's `global-error.tsx`, outside every provider),
  `packages/ui/src/components/page-header.tsx` with `page-header.test.tsx`.
- `apps/admin/src/lib/components/admin-header/admin-header.tsx`.
- The three root layouts that apply `fontVariables`: `apps/{admin,platform,marketing}/src/app/layout.tsx`.
- `apps/storybook/.storybook/preview-head.html`, `apps/storybook/README.md`,
  `apps/storybook/src/theme/typography.stories.tsx`,
  `apps/storybook/src/composites/form-pill.stories.tsx` and `plus-row-button.stories.tsx`.
- The root `vitest.config.ts` (which projects exist and what each includes),
  `.dependency-cruiser.*` (what `@repo/ui` may import from `@repo/mui`).
- `packages/eslint-config/base.js` and `next.js`.
- `~/.claude/skills/_shared/rules.md` (the manifesto).

## Live-verified facts (read from the tree on 2026-12-09 at `022c86d5c`)

- `packages/mui/src/fonts/index.ts` loads `Barlow` (subsets `latin`, `latin-ext`; weights
  300, 400, 500, 600, 700; `display: "swap"`; variable `--font-base`) and `Barlow_Condensed`
  (same subsets; weights 600, 700, 800; variable `--font-display`) from `next/font/google`
  and exports `fontBase`, `fontDisplay`, `fontVariables`. Its importers are the three root
  layouts and nothing else.
- The installed `next` is 16.2.6. Its font catalog
  (`next/dist/compiled/@next/font/dist/google/font-data.json`) lists `Fira Sans` and
  `Fira Sans Extra Condensed`, each with weights 100 to 900, styles normal and italic, and
  subsets `cyrillic`, `cyrillic-ext`, `greek`, `greek-ext`, `latin`, `latin-ext`,
  `vietnamese`.
- A source grep for `barlow` (case-insensitive, outside `node_modules`, `.next` and
  `initiatives/`) hits: `packages/mui/src/fonts/index.ts`;
  `packages/mui/src/theme/typography.ts:21-22` (`FONT_BASE`, `FONT_DISPLAY`);
  `packages/mui/src/theme/components/toggle-button.ts:5`;
  `packages/ui/src/components/form-section/form-section.tsx:11`;
  `packages/ui/src/components/form-pill/form-pill.tsx:12`;
  `packages/ui/src/components/error-pages/global-error-page-content.tsx:10`;
  `apps/storybook/.storybook/preview-head.html` (the Google Fonts link and the two
  variables); `packages/mui/README.md` (three lines); `apps/storybook/README.md:21`;
  the descriptions in `form-pill.stories.tsx:9` and `plus-row-button.stories.tsx:9`.
- `typography.ts` line heights today: `hero` 0.95; `h1`, `h2`, `h3` 1; `h4` 1.1; `h5`,
  `h6` 1.2.
- Display headings that clip (`noWrap`): `packages/ui/src/components/page-header.tsx:61`
  (`h1`) and `apps/admin/src/lib/components/admin-header/admin-header.tsx:60` (`h3`). The
  two `h5` that clip in `apps/platform/src/modules/athletes/components/athlete-detail-drawer/`
  already sit at 1.2, and `typography.stories.tsx:164` is an `h4` demo.

## Rulings this step is built on (planner 2026-12-09; the owner accepted the contour the same day)

- **R1 — the pairing.** Body: Fira Sans, weights 300, 400, 500, 600, 700. Display: Fira Sans
  Extra Condensed, weights 600, 700, 800. Both with subsets `latin`, `latin-ext`,
  `cyrillic`, `cyrillic-ext`, `display: "swap"`, and the variables `--font-base` and
  `--font-display` unchanged. `cyrillic-ext` is not optional: in Fira the hryvnia sign
  (U+20B4) lives in that file, and without it every price sets ₴ in a fallback face.
- **R2 — the line-height floor.** `hero`, `h1`, `h2` and `h3` become 1.1; `h4` (1.1), `h5`
  and `h6` (1.2) and every body variant stay. No display variant sits below 1.1. No size,
  weight or letter spacing changes. Rationale (the designer's measurement): below 1.1 the
  tails of Д, Ц, Щ on one line touch the breve of Й and the dots of Ї on the next.
- **R3 — the two clipped headings.** A heading with `noWrap` cuts off whatever rises above
  its line box, so `page-header.tsx:61` and `admin-header.tsx:60` get line height 1.2, set
  where the `noWrap` is.
- **R4 — the swap surface.** The family names are written in exactly two files of
  `packages/mui`: the loader (`fonts/index.ts`, the `next/font/google` imports) and the one
  place that holds the two fallback stacks (today `FONT_BASE` and `FONT_DISPLAY` in
  `typography.ts`). `toggle-button.ts`, `form-section.tsx` and `form-pill.tsx` stop naming a
  family: bring to the gate how each reads the stack instead (the theme's
  `typography.fontFamily`, or the shared constant, whichever the dependency rules and the
  component's own shape allow), and what `global-error-page-content.tsx` does, since it
  renders outside every provider. Outside those two files and Storybook's
  `preview-head.html` no source file names a font family. Rationale: the pairing will be
  swapped once more, and a swap that needs a grep is a swap that misses a file.
- **R5 — Storybook.** `preview-head.html` loads the same two families from Google Fonts
  with the same weights and sets the same two variables; the Cyrillic subsets come with
  Google's CSS by `unicode-range`. The story descriptions and the READMEs name the faces
  that are loaded, or stop naming a face where the name adds nothing.
- **R6 — nothing else moves.** No component gets a new size, spacing or wrap to fit the new
  metrics in this step. If a place visibly breaks under Fira (a label that no longer fits, a
  header that wraps), report it at the gate or in your final report with its file and line;
  do not fix layout here.
- **R7 — no new user-facing strings.** This step adds none. If you find you need one, stop
  and report.

## Scope fence

- **Touch:** `packages/mui/src/fonts/**`, `packages/mui/src/theme/typography.ts`,
  `packages/mui/src/theme/components/toggle-button.ts`, `packages/mui/README.md`, a barrel
  or `package.json` export of `packages/mui` if R4's shared constant needs one;
  `packages/ui/src/components/form-section/form-section.tsx`,
  `packages/ui/src/components/form-pill/form-pill.tsx`,
  `packages/ui/src/components/error-pages/global-error-page-content.tsx`,
  `packages/ui/src/components/page-header.tsx` and its test;
  `apps/admin/src/lib/components/admin-header/admin-header.tsx`;
  `apps/storybook/.storybook/preview-head.html`, `apps/storybook/README.md`, the two story
  descriptions; new test files beside what they pin. A direct consumer of a granted change
  (an importing test, a barrel, a story of a touched component) may change with it,
  recorded as a `fence` deviation in your report.
- **Do NOT touch:** the three root layouts (the variables keep their names, so they need no
  change); any other component, module or route of the three apps; `packages/api-server/**`,
  `packages/contracts/**`, `prisma/**`; `.github/**`, lockfiles, `pnpm-workspace.yaml` (no
  new dependency, no version change); `initiatives/**`, `CLAUDE.md`, `docs/**`; any `.env*`
  file.
- **Secrets.** Never read `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`;
  never print an env value.

## Sacred (charter)

The iOS wire contract · production data (this step touches no data) · dep-cruiser context
rules (`@repo/ui` imports no contracts; check what it may import from `@repo/mui` before
you design R4).

## Acceptance gates (verify yourself at your final HEAD)

- `pnpm exec vitest run --project ui --maxWorkers=2`, `--project admin` and
  `--project platform` green (fenced, one at a time), plus whichever project holds the new
  theme tests.
- `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check` clean. The pre-push
  gate of this repository is `pnpm dep:check`, then lint and check-types over the changed
  cone: run it at your final HEAD, since no push runs it inside the run.
- The three apps and Storybook build, fenced, one at a time (`next/font/google` downloads
  the faces at build time). After the marketing build, show from the emitted CSS that the
  body face has an `@font-face` whose `unicode-range` covers U+20B4 and one that covers the
  Cyrillic block (U+0400–04FF), and the same Cyrillic coverage for the display face. Bring
  to the gate how you will show it.
- Grep gate: a case-insensitive grep for `barlow` outside `node_modules`, `.next`,
  `initiatives/` and build output has no hit; a grep for `Fira` in source files hits only
  the two files of R4, `preview-head.html`, and prose (READMEs, story descriptions).
- Tests that must exist, each shown red under a mutant (name the mutants in your report):
  no display variant of the theme (`hero`, `h1` to `h6`) has a line height below 1.1
  (mutant: `h1` back to 1); the title heading of `PageHeader` renders with line height 1.2
  when it clips (mutant: the override removed); the swap-surface rule of R4 as a test or a
  lint rule if one fits the repository's rails without violating its own grep gates,
  otherwise as the grep gate above, and say which at the gate.
- The branch's file list holds no file under `initiatives/`, no `CLAUDE.md`, no
  `.feature-dev/`.
- Propose in your final report the owner's hand checklist (where, then what to see; about
  eight items): the three apps and Storybook, the places where headings are densest, a
  clipped page title in the admin and in the platform, a price with ₴ and a line of
  Ukrainian text typed into any field or story.

## Standing constraints

- The repository is PUBLIC: no secrets, no athlete data, no production rows in any committed
  file.
- No comments in code; delete comments in regions you edit.
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's
  palette; no px dimensions in flex or card sizing.
- Commitlint: lowercase subject, body lines at most 100 characters, long bodies through
  `git commit -F`; never `--no-verify`; no signatures or attribution lines anywhere; no
  Cyrillic in any command that contains `git commit` or `gh pr` (a Ukrainian test string
  lives in a file, never in a command line).
- Branch `feat/storefront-billing-fonts-cyrillic` from `main`. The repository squash-merges,
  so never stack this branch on another. You push nothing and open no pull request.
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
  time. The run is stock: no cap on your internal fan-out beyond the skill's own.
- This step needs no database and no server. Never start `next dev` or any server: the
  owner's look is his, in his own tab.
- End every turn declaring where you left the tree (branch, clean or dirty, last commit).

## Plan-gate report

Bring, each with your recommendation and never as an option list: the loader as it will
read (the two calls, in prose and as declarations only); how each of the four files that
name Barlow today gets its family after the change, and where the one fallback constant
lives (R4), with the dependency rule that allows it; the global error page's answer; the
exact places of the two 1.2 overrides; the Storybook head as it will load the faces; the
test files with their describe blocks and the mutants; how the `unicode-range` proof is
taken from the build; every place your research found that may visibly break under the new
metrics (file and line, no fix); anything in this file the tree contradicts. The artifacts
carry no code: paths, signatures, strings and criteria in prose, a declaration at most.
