/feature from-plan 1797420113 Implement the second leg of step 0.4f1 of storefront-billing (the final font pairing: Inter, and Science Gothic at width 50) from the ratified artifacts to a committed local branch, under the rulings below.

You are the IMPLEMENTER of the second leg of step 0.4f1. The planner's Opus executor researched, designed and planned this leg, and the plan gate ran twice on 2026-12-16: a revision, then the ratification (the rulings below). Nothing of this leg is implemented yet. Your run is `/feature from-plan`: Stage 4 pre-flight, the implementation of the plan's eight tasks, round one of the step's two review rounds with its one fix pass, the tests, the documents, the final verification, and the end on a committed local branch. Nothing is pushed, and no pull request is opened, edited or commented on, by you or by any agent under you: the planner publishes on the owner's go-ahead.

## Where things are

- **The branch.** `feat/storefront-billing-fonts-cyrillic` is checked out and clean at the HEAD your spawn message names. It already exists: it holds the first leg of this step (pairing C), published as draft pull request #490 at `7a70acce9`, and above that the planner's local merges of `main`, which brought initiative docs only (this file among them). You create no branch and switch to none: Stage 4 pre-flight takes the lock and writes `tasks.md`, and your commits go on top of that HEAD, with nothing amended, rebased or forced. The review of the whole step and the later pull request are against `main` (read it as `origin/main`: the local `main` is stale). Your own diff, the one round one reviews, starts at the HEAD you were given: the commits below it were reviewed twice.
- **The starting HEAD in the artifacts.** `plan.md` and `design.md` name `c70811d09` as the starting HEAD. Read the HEAD of your spawn message in its place: the two differ by a merge of `main` that brought initiative docs only, so every measurement taken at `c70811d09` holds. `git log --oneline <your starting HEAD>..HEAD` lists your commits.
- **The artifacts.** `.feature-dev/1797420113/`: `research.md` (sections 0 to 16, and section 17 with the planner's measurements of the ruled mechanism), `design.md` (decisions D1 to D12, alternatives A1 to A10, the proofs in section 8, the probes in section 9), `plan.md` (tasks T1 to T8 in four waves under "Task Order", the mutants M1 to M42, the report of places that may visibly break, the proposal of the owner's checklist), `gate-revision-1.md` (the planner's revision as the stage agent received it), `fetch/` (the font files, Google's saved CSS responses and `manifest.txt` with every sha256), `request.md`, `notes.md`. `design.md` and `plan.md` there are the regenerated ones, and they are the ratified artifacts. The first design and plan, which the gate did not ratify, lie outside this directory and are no source for anything.
- **The step prompt.** `initiatives/storefront-billing/step-0.4f1-swap-prompt.md`. Read it in full: its rulings S1 to S9, its live facts, the fence and the acceptance gates are the request's detail. The lines this file supersedes are listed under "Superseded lines".
- **The initiative.** `initiatives/storefront-billing/`: `design-0.4.md` ("Round 3", with the corrections of this gate), `step-0.4f1-gate.md`, `step-0.4f1-prompt.md` (the first leg's rulings R2 to R7 hold where the swap prompt does not replace them), `deferred.md` rows SB-118 to SB-121. Read-only for you: nothing under `initiatives/` enters a commit.

## The step's request (the step prompt's opening, verbatim)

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

## Plan-gate rulings (planner, 2026-12-16)

The owner named the run's shape at the contour: delegated mode, stock concurrency, full calibre. No item of the gate went to him: none is a product call, money, a sacred contract or a change of scope. Every ruling below is the planner's, with its rationale. Where a ruling and an artifact disagree, the ruling wins.

**How to read the labels.** Rulings G1 to G9 are revision 1, quoted as it was sent. It answered the FIRST design and plan, so its labels name their items: "design D1 (Probe B)" is the first design's decision, "your A3" its third alternative (the composition through variables), "your Q1" to "your Q10" the first plan's questions (every Q that a G ruling names, with or without "your", is one of those ten), "T0" its dev probe. The artifacts in the directory were regenerated under that revision. In them the ruled composition is decision D1, the composition G1 refuses is alternative A3, and there is no T0. Probes A, B and C are research's and keep their names. Rulings 10 to 18 answer the regenerated plan's questions Q1 to Q6 (each named as "the plan's") and add what this handoff needs.

**G1. The composition: design D1 (Probe B) is not ratified. The display family is composed through CSS variables (your A3).**

Why. D1 rests on what `next` names the family it generates for a `next/font/local` call. Nothing documents that name, and the three implementations at hand disagree around it: Turbopack keeps the binding identifier for the class, the variable and the fallback face even when a `font-family` is declared (your Probe A); the webpack path builds them from the first `@font-face` family, so there a declared family does reach the variable (`next/dist/build/webpack/loaders/next-font-loader/postcss-next-font.js:40-53`, under a comment that still says "Hash font-family names" above code that no longer hashes: the naming has changed before); Storybook's plugin names a local face `font-<md5>` (`vite-plugin-storybook-nextjs/dist/index.js:4008`). A change of that naming in a Next upgrade would leave the Latin headings right and silently drop the Cyrillic and extended ones to Arial, with types, lint, the guard and the build green. The documented contract of next/font is the `variable` option, and the mechanism below rests on that alone. Both mechanisms compose today (measured, below); the ruling is about what each stands on.

The mechanism, in prose:

- One `localFont` call per subset file, five calls. Each binds a variable of its own (`--font-display-<subset>`). No call declares a `font-family`: each keeps the family next generates, whatever it is named. Each declares its `unicode-range`, copied verbatim from Google's saved CSS. Weight `"600 800"`, `display: "swap"`, `preload` per ruling G2. Only the latin call keeps its adjusted fallback face (the only file that holds the averaging string); the other four set `adjustFontFallback: false`.
- `--font-display` is composed in a CSS module beside the loader, in `packages/mui/src/fonts/`: one class with one declaration, `--font-display` as the list of the five variables, each through `var()`, in this order: cyrillic, cyrillic-ext, latin-ext, vietnamese, latin.
- The order is law. Latin is last because its variable holds the family and its Arial fallback face, and that face covers every character Arial has, so nothing after it in the list is ever reached. Cyrillic-ext comes before latin-ext so that the hryvnia sign resolves from the 15,936-byte file. Latin-ext comes before vietnamese, as in Google's own precedence.
- `fontVariables` joins the base variable class, the five display variable classes and the composition class, and nothing else. The three layouts stay untouched: they already put `fontVariables` on `<body>`, so the composition is on the element that defines the five variables.
- The `fontDisplay` export goes (it has no importer); the five display bindings are module-private and used by `fontVariables`, so lint needs no dummy export. Q4 and Q5 fall away, and call order carries no meaning any more.
- The CSS module needs a type declaration in `@repo/mui`. Measured: without one `pnpm --filter @repo/mui check-types` fails with TS2307; with a sibling declaration file (`<name>.module.css.d.ts`) that types the one class exactly it passes, and so do eslint without `--fix` on the files, `pnpm dep:check` (no violations) and prettier. Type the class exactly, with no index signature: `noUncheckedIndexedAccess` is on, and an index signature would make the class `string | undefined`.
- Why a CSS module and not `GlobalStyles` in `NextProvider` or the theme's baseline: the composition must sit on the element that carries the five variable classes, and a class inside `fontVariables` goes wherever they go; the theme is shared with Storybook, whose head binds `--font-display` itself, and a baseline rule would break it there.
- A known cost, to be said in the README and shown as an informational line of P2: U+0131, U+0152 to U+0153, U+2020 and the combining U+0304, U+0308, U+0329 lie in the latin range and in latin-ext's too (the last three also in vietnamese's). With latin last they resolve from latin-ext, on demand, instead of the preloaded latin file. Accepted: none of them occurs in the product's headings, and the ranges stay verbatim.
- Storybook is unchanged by this ruling: its head binds `--font-display` to "Science Gothic" and loads Google's width-50 faces.

The planner's measurements (2026-12-16; a scratch app on the installed `next` 16.2.6 linked to the store, the fonts module in a sibling package behind a `node_modules` symlink, `turbopack.root` the repository root; removed afterwards):

- `next build` (Turbopack), the mechanism above: five `@font-face` rules, families `displayCyrillic`, `displayCyrillicExt`, `displayLatinExt`, `displayVietnamese`, `displayLatin` (the bindings of that probe), each with its range, `font-display:swap`, `font-weight:600 800`; one fallback face `displayLatin Fallback` (`local(Arial)`, 155.99% / 55.63% / 0.0% / 69.75%); five variable classes, the latin one `--font-display-latin:"displayLatin", "displayLatin Fallback"`, the others their one family; the module's class emitted as `--font-display:var(--font-display-cyrillic), var(--font-display-cyrillic-ext), var(--font-display-latin-ext), var(--font-display-vietnamese), var(--font-display-latin)`. The CSS module compiles from the sibling package. `next-font-manifest.json` lists the cyrillic, cyrillic-ext and latin files for the route. The same five media files serve both mechanisms.
- `next dev` on 127.0.0.1:4790, started fenced and stopped by its own process id: the same rules, the same names, for this mechanism and for Probe B's. So your Q2 is closed twice: the dev server names as the build does, and the ruled mechanism does not depend on the name. T0 is dropped; nobody starts `next dev` in this run.
- Headless Chromium (playwright-core 1.59.1) on that dev page, headings at 36 px, weight 700, uppercase, `font-family: var(--font-display), "Science Gothic", sans-serif`: the body's computed `--font-display` is the five families and the fallback, in the order above; a Latin heading, a Ukrainian one, `99,00 ₴`, `Śż`, `œ†` and a mixed line all set in the web face ("Science Gothic UltraCondensed", custom font, by CDP `CSS.getPlatformFontsForNode`); a Greek line falls to the system face; the files fetched are latin, cyrillic, cyrillic-ext and latin-ext, the vietnamese face stays unloaded; the three preload links are latin, cyrillic, cyrillic-ext. Probe B's page gives the same faces and the same widths (354, 398, 113, 37 and 41 px for those five lines).

**G2 (your Q1, S4). Preload the display family's cyrillic-ext.** The preloaded subsets are: Inter `latin`, `cyrillic`; Science Gothic `latin`, `cyrillic`, `cyrillic-ext`. Five files, 143,032 B a route. Rationale: 16 KB once per visitor keeps the price on the page that sells from changing a glyph after it is drawn, and it settles the loader and its guard before 0.4g. Nothing more for Inter.

**G3 (your Q3). The two test-support modules and their tests are granted.** `next-font-calls.ts` reads the loader through the TypeScript compiler API (`typescript` is already a devDependency of `@repo/ui`): no hand-written scanner. Rationale: a real parser has no edge cases of its own to test, and the first leg's CodeQL alert came from a hand-rolled one. Its signature and its tests follow what the guard needs under G1.

**G4 (the fence). Granted beyond the prompt's list:** the composition CSS module and its declaration file under `packages/mui/src/fonts/`; `packages/ui/src/test/next-font-calls.ts`, `google-fonts-family.ts` and their tests. Nothing else: no theme file, no layout, no provider, no exports map, no app or turbo config, no lockfile.

**G5 (your Q6). `FONT_FAMILY_DISPLAY` stays "Science Gothic" and the stacks keep their shape.** The README says what the quoted name matches (Storybook's faces, a local install) and that in the apps the web families are the generated ones, reached through the variable.

**G6 (your Q7, Q8, Q10). Accepted as recommended:** Storybook on Google with exactly the saved URL; the vietnamese file committed and loaded on demand; the pixel proofs by request routing with no server and no port.

**G7 (the guard under G1).** It keeps every guarantee it has and pins the new shape. At least:

- the base call as you designed it (exact import, one call, `--font-base`, exactly the ruled subsets, swap, no other option);
- exactly five local calls, each subset of the cut from its own file once; every file and the licence present;
- each local call binds exactly one variable of its own, and the loader binds exactly these six variables in all;
- no local call declares a `font-family`; each declares exactly one `unicode-range`; `600 800` and swap on each;
- exactly the ruled subsets preloaded;
- exactly one local call keeps its adjusted fallback, and the others turn it off;
- the composition module declares `--font-display` exactly once, its value is exactly the five calls' variables through `var()`, each once, in the ruled order, and the last one is the call that keeps its fallback;
- `fontVariables` joins exactly the base variable class, the five display variable classes and the composition class (this closes SB-119's third blind spot, as S7 asked);
- the stacks, Storybook's head and the repository scan as you designed them.

Each guarantee red under a named mutant of its own, including: a variable class left out of `fontVariables`; an extra class added to it; the latin variable moved off the end of the composition; latin-ext moved before cyrillic-ext; a variable in the composition that no call binds; a `font-family` declaration added to one call; the fallback turned off on the latin call, and left on at a second call. The guard reads the module's declaration with the helpers it already has for the head's custom properties, and still names no family itself.

**G8 (your Q9). No deferred row about Turbopack's naming:** nothing rests on it now. The planner writes the reason for this ruling into the initiative's records.

**G9 (the proofs).** P1 reads five display families and the composition rule from the emitted CSS (expected still 14 `@font-face`: 7 Inter, 5 display, 2 fallback) and the manifest's five preloads per route. P2 (a) shows the body's computed `--font-display`, the five families in `document.fonts`, which files a Latin and a Ukrainian heading load, that `99,00 ₴` adds cyrillic-ext and not latin-ext, and only custom fonts by CDP; one informational line shows where `œ`, `†` and `ı` resolve. The early marketing build in the swap task stays: it re-proves the composition on the real tree before anything builds on it. The rest of P1, P2 and P3 as you planned.

**10. P2's page is each build's own prerendered `server/app/_not-found.html` (the plan's Q1): accepted.** Rationale: it carries the real `<body>` classes and the real stylesheet link, so it shows that the composition reaches a page, which a hand-built page could not. Checked by the planner on the builds in the tree: the file exists for marketing, admin and platform; its `<body>` carries the classes of `fontVariables`; it links one stylesheet, and that stylesheet holds the font rules; it carries no font preload link, so what P2 (a) reads as loaded is loaded by use. Preloads per route are P1's, read from `next-font-manifest.json`.

**11. `preload` is written out on every display call (the plan's Q2): accepted.** Rationale: the decision is per file and reads at the call; the guard counts an absent flag as on, so the guarantee does not depend on the style.

**12. `fontBase` stays exported (the plan's Q3): accepted.** Rationale: nothing asked for a change of the text family's export.

**13. The composition class is named `variable` and its module is imported as `fontDisplay` (the plan's Q4): accepted.** That `fontDisplay` is a module-private import, never an export. G1's "the `fontDisplay` export goes" is about the first leg's next/font export of that name, which is removed.

**14. SB-119's fourth blind spot (the plan's Q5) is the planner's:** the deferred row gets the line about the composition module; no code in this leg.

**15. The stale anchor in research section 10 (the plan's Q6):** noted. The tree's lines, which the design uses, are the right ones.

**16. The pixel proofs are yours to write and to run, and a browser that cannot start blocks nothing.** The rule is under "How this run proceeds", "Escalations". Rationale: your sandbox may refuse a browser, the code does not depend on the answer, and the planner runs the same scripts in his own verification either way.

**17. T5 and T6 are committed when they are done, before T4's agents start.** The plan runs T5 and T6 in wave 1 and commits them after T4 (C3, then C4 and C5), which would leave their work uncommitted while T4's agents are alive. The rule of the uncommitted tree wins: the branch reads C1, C2, C4, C5, C3, C6. Rationale: the line heights do not depend on the swap, and each of those commits is green alone.

**18. A pixel proof confirms the face before it measures.** In P2 (b) to (d) and in every measurement of P3, the script first shows that the text it is about to measure rendered in the web face, and fails instead of measuring when it did not. The check is yours to choose (CDP `CSS.getPlatformFontsForNode` listing custom fonts only, where the node holds text of its own; for the title input, whose text lies in the browser's own inner node, the same string in an element given the input's computed font), and the same script shows once that the check goes false when the font files are withheld. The context of P2 (d) that aborts the display media on purpose is exempt and says so in its output. Rationale: a fulfilled request does not show that a face was applied, and a clipped title or a line gap read in a fallback face would pass while proving nothing.

## Facts established at the gate (the planner's own checks, 2026-12-16, at `c70811d09`)

- **The compiler under the test runners.** A throwaway module under `packages/ui/src/test/` that default-imports `typescript` and walks a source text with `createSourceFile`, `forEachChild`, `isImportDeclaration` and `isStringLiteral`, with a test beside it: eslint `--max-warnings 0` without `--fix` exits 0; `pnpm --filter @repo/ui check-types` exits 0; the test passes on `pnpm exec vitest run --project ui` and on `pnpm --filter @repo/ui test`. Removed afterwards.
- **The guard's own helper reads the composition.** `customPropertyValues(css, "--font-display")` (`font-swap-surface.test.ts:154`) over the composition's declaration returns exactly one value: the `--font-display-<subset>` names inside `var()` do not match, since none is followed by a colon. `fontFamilyList` splits that value into five `var()` entries.
- **Anchors.** `CLIPPED_TITLE_LINE_HEIGHT` at `packages/ui/src/components/page-header.tsx:11` (used at 59 and 68) and at `apps/admin/src/lib/components/admin-header/admin-header.tsx:10` (used at 62); the test constants at `page-header.test.tsx:8` and `admin-header.test.tsx:11`. The five story ids of P3 are in the built Storybook's `index.json`. The five files of the cut and `OFL.txt` lie under `fetch/` with the names and sizes of plan T1, and the saved CSS marks each face with a `/* <subset> */` comment.
- **What formats the new files.** `pnpm format:check` and lint-staged's prettier cover `ts`, `tsx`, `md` and `json`; lint-staged's eslint covers `ts` and `tsx` under `apps` and `packages`. So the declaration file is linted and formatted like any source, and the CSS module is formatted by nothing: write it as Prettier writes CSS and check it with `prettier --check` on its path (the planner's probe file passed that check).
- **How the apps reach the package.** No app sets `transpilePackages`: Turbopack compiles `@repo/mui` from source through the workspace link, as it does for the loader today. The planner's probe compiled a CSS module from a sibling package behind such a link; T4's early marketing build shows it on the real tree.
- **Inter's bytes move, the display family's do not.** The 143,032 bytes of G2 and every Inter number in the artifacts are what Google served on 2026-12-16. A build fetches Inter again and may get files a few bytes different: P1 reports what the build got, and a difference in Inter's bytes alone is no failure. What must hold: five preloaded files per route, of the ruled subsets; every emitted display file sha256-equal to its committed file.
- **Commit scopes.** The first leg's commits on this branch use `feat(fonts)`, `test(fonts)`, `docs(fonts)`, `fix(ui)`, `fix(admin)`: the plan's subjects C1 to C6 pass the commit-msg hook as written (lowercase subject, header at most 100 characters).

## Superseded lines (this file wins)

- The step prompt's "STOP at the plan gate" line and its "end your turn with a one-line interim report … the planner resumes you" line: nothing resumes a Codex leg. The gate is answered (this file); you stay in your turn on `wait_agent` until every helper has reported, and your final message ends the run.
- The step prompt's live fact about the local loader, "a `font-family` there replaces the generated family name": under Turbopack it reaches the `@font-face` only (research, Probe A), and no call declares one (G1).
- The step prompt's S2, "loaded through `next/font/local` bound to `--font-display`", and its deliverable 2: five calls, each bound to a variable of its own, composed into `--font-display` (G1). S2's "at thirteen uses": the display family has 22 (seven variants, six direct uses, nine theme reads).
- The step prompt's byte counts for Science Gothic and Inter (a Chrome user agent's): the committed files are the ones Google serves next/font's own user agent, with the sizes and hashes of plan T1.
- The step prompt's S4 "if the gate adds it" and deliverable 1's "if the gate rules so": the gate adds the display family's `cyrillic-ext` (G2).
- The step prompt's fence grants "an export of `packages/mui/package.json` if S2 needs one" and "a build setting of an app or of `turbo.json`": neither is needed, neither is used (G4).
- The step prompt's acceptance gate "A static server for built output on a spare loopback port … is allowed": not used. No server and no port in this run (G6).
- The step prompt's standing constraint about the network ("fetching the font files and the licence text … once is allowed"): research did that. The files are in `fetch/`; T1 copies them, and you fetch nothing.
- `plan.md` "Task Order", "Commit order C1 → C2 → C3 → C4 → C5 → C6 is fixed", and its wave 2 line "Commit C3, then C4 (T5) and C5 (T6)": ruling 17.
- `plan.md` T8 step 10, "checked with `ps`": you list no processes (below).
- `plan.md` "After ratification" in the executor's words and every mention of "the orchestrator": that is you.
- `design.md` and `plan.md`, "stop and report to the planner" at T4's early build: for you that is the stop rule under "How this run proceeds".

## How this run proceeds

A block on one task is not a block on the leg: what does not depend on the blocked point is finished and committed first, and the report names the point.

Editing, formatting and committing files inside the fence is ordinary work at every stage of this run. Never tell an agent to make "no mutations": the mutant campaign below is a named verification step with its own restore rule, not a ban on changing files.

### Stage 4 — pre-flight and implementation

- No branch is created (above). Take the lock as the skill says and write `tasks.md` from `plan.md` (T1 to T8, the waves under "Task Order"), with rulings 10 to 18 folded into the tasks they touch.
- Implement wave by wave, in the plan's order, with `pipeline_worker` implement agents as the skill says. The implement agents write, and you commit each checkpoint they leave before your next spawn, then re-verify file presence after every agent round; you never write code yourself to have something to commit. The commits are the plan's C1 to C6, in the order of ruling 17, each with type-check, lint and the affected tests green before it.
- **T4's early marketing build and P1 are a stop rule.** If the emitted CSS, the body classes of the prerendered page or the manifest differ from what T4's acceptance expects (five display faces over the five committed files, one display fallback face, five variable classes, the composition rule in the ruled order, seven body classes, five preloads per route, no `font-stretch`), nothing more is built on T4: commit what T4 produced as its checkpoint, so that the tree ends clean and the planner can read it (T5 and T6 are committed by then), run no T7 and no review round on it, and report `blocked` with the emitted rules quoted. Do not change the mechanism to make the build agree: the mechanism is ruled.
- No visual check of the apps by you: the look is the owner's, on his own stack.

### Stage 5–6 — review-flow at deep, round one of two

- Run the flow as the skill says: fresh lenses, refuters and breaker as `pipeline_worker` agents, the sweep, the synthesis into `.feature-dev/1797420113/review.md`, the triage, then exactly one fix pass. The diff is `<your starting HEAD>..HEAD`. Caller context for the flow: this file (the request and the rulings), `research.md`, `design.md`, and the battery commands of plan T8.
- The triage is the ruling: apply exactly the fix-now set in one pass (a typed checkpoint subject naming the change), run type-check, lint and the affected tests before the commit, and never re-review the fix diff. A finding whose fix would cross the fence, change the ruled mechanism, the preloaded subsets, the composition order or a font file is never fix-now: it is a carry-forward or a deferral in the report, or a design-change escalation that ends the run `blocked` with the facts.

### Stage 7–8 — test and docs

- Test agent: the regression tests of the fix-now set and the acceptance criteria not yet covered (`plan.md`, "Test Strategy"); the tasks already write the planned tests, so fill gaps and do not duplicate.
- Docs agent: plan task T7 lands in wave 3; this agent checks `packages/mui/README.md` against the final code and the guard's cases, and corrects drift only. `apps/storybook/README.md` is read and stays as it is unless a sentence of it has become false.
- Checkpoint commits, `test:` then `docs:` (a stage with nothing to change commits nothing).

### Stage 9 — finalize

- The battery at the FINAL HEAD, inside the fence, one heavy command at a time, as plan T8 lists it: the four vitest runs; `check-types`, `lint` on the clean committed tree (then `git status`: a rewrite is committed on its own and reported), `dep:check`, `format:check`; the pre-push gate; the builds of marketing, admin, platform and Storybook; P1; P2 and P3; the mutant campaign; the grep gates; the branch's file list.
- **The mutant campaign** (M1 to M42): every change is committed before it starts. One mutant at a time: take a content copy of the file under `.feature-dev/1797420113/tmp/`, apply the mutant, run the named test file, record the red cases, restore the file from the copy and verify it by sha256 (never `git checkout --` and never `git restore`). A file a mutant adds is deleted afterwards, a file it moves is moved back, and `git status` is clean before the next one.
- The run ends there: the branch committed, the tree clean, the skill's `handoff.md` written under `.feature-dev/1797420113/`. No push, no pull request, no pull request body.

### Escalations

- Every fenced command (`systemd-run --user …`) and every git write is requested with escalation up front, as your preamble says.
- **The app builds reach the network once each.** `next build` of marketing, admin and platform downloads the text family from Google Fonts (`fonts.googleapis.com`, `fonts.gstatic.com`) through `next/font/google`: the project's own tooling, as on `main` today, and it sends nothing of the project. Say so in the escalation request of each build. The display family needs no network, which P1 shows. The Storybook build fetches nothing.
- **P2 and P3 launch a headless browser.** playwright-core is loaded by its absolute path in the store and the headless shell by its absolute path, as plan T8 gives them; nothing is installed. Request the command with escalation up front, inside the fence, on this stated ground: the browser is served everything from disk through request routing: the build's own files and, for the built Storybook, Google's stylesheet and font files as research saved them under `fetch/` (plan T8, steps 5 and 6). It opens no port and reaches no network: a request the script does not serve from disk is aborted and listed. The browser keeps its own profile in the launcher's default temporary directory; your scripts write their outputs, their logs and their images under `.feature-dev/1797420113/proofs/`, and nothing of yours goes under `/tmp`. Each script closes its browser in a `finally` and exits; you await the command.
- **If the browser cannot run** (the approval review refuses the launch and its refusal is final, or the browser does not start in your environment): that is no defect of the code and no reason to change a file of the repository. Keep the scripts under `proofs/`, finish everything else, and name in your report each proof that was not taken, with the refusal's or the error's own text. The planner runs your scripts in his verification. P1, the builds and every other gate are not affected by it.
- No other network use: no fetch of your own, no install.

## Scope fence (from the step prompt, verbatim, then the grants of G4)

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

Granted by G4, each recorded in your report's `deviations` as a `fence` entry all the same: `packages/mui/src/fonts/font-display.module.css` and `font-display.module.css.d.ts` (they lie under the granted directory; they are named because they are a new kind of file in this repository); `packages/ui/src/test/next-font-calls.ts`, `next-font-calls.test.ts`, `google-fonts-family.ts`, `google-fonts-family.test.ts`. The other route of S2 is not taken, so the theme and the six files stay untouched. Nothing else: no theme file, no layout, no provider, no exports map, no app or turbo config, no lockfile.

## Sacred (charter)

The iOS wire contract · production data (this leg touches no data) · dep-cruiser context
rules (`@repo/ui` imports no contracts; what it may import from `@repo/mui` is as the first
leg left it).

## Acceptance gates (the step prompt's, verbatim; "Superseded lines" above says which sentences no longer apply)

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

How each gate is taken, command by command, is plan T8; the proofs are design section 8 with G9 and rulings 10 and 18.

## Standing constraints

- The repository is PUBLIC: no secrets, no athlete data, no production rows in any committed file. The font files and the licence text are public and are committed.
- No comments in code, CSS included; delete comments in regions you edit. A directive a tool reads (a vitest environment docblock, an eslint directive) is not a comment. No AI attribution, signature or trailer anywhere: not in commits, not in code (the owner's rule overrides any harness reminder).
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's palette; no px dimensions in flex or card sizing.
- Workspace boundaries: no dependency is added to any package, and the lockfile and `pnpm-workspace.yaml` do not change (S8). No new user-facing string.
- **The guard's whole-word trap** (plan, "Standing rules"): no scanned source file outside the three swap-surface files may hold the word "inter" standing alone in any letter case, or "science" and "gothic" joined by a space, `_`, `+` or `-`. That covers test titles, fixtures and the contents of the new test-support modules, the composition module and its declaration file; fixtures use fictional names. Every implement prompt you write carries this rule. Proof scripts stay under `.feature-dev/`.
- The WOFF2 files are copied and hashed, never opened or read into a prompt.
- Commitlint: lowercase conventional subject at most 100 characters, body lines at most 100 characters, long bodies through `git commit -F <file>`; never `--no-verify`; no Cyrillic in any command that contains `git commit` (a Ukrainian test string lives in a file, never on a command line).
- The pre-commit hook runs check-secrets and lint-staged (eslint and prettier); a red hook is root-cause work. The pre-push hook is not met in this run, since nothing is pushed; its task set is the pre-push gate of the acceptance gates, which you run yourself.
- You push nothing and open no pull request. `git push` and `gh pr` are never typed in this run; the merge is the owner's.
- Nothing of value sits uncommitted while any subagent may still be alive. Each helper returns its whole report as its last message, never as a report file. No polling: never `sleep`-loop on a helper; wait on `wait_agent`. Await every command you start, and leave no background process behind.
- This leg needs no database. The owner's local stack is not yours: never touch the container `tdp-platform-db` or the ports 3000, 4710 to 4713 and 5432. Never start `next dev` or any server.
- You list no host state: no `ps`, `pgrep`, `ss`, `lsof`, `systemctl` or `docker` listing of your own. Cleanup is shown by awaiting every command and by `git status`; the planner lists the host after you exit.
- Never read `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`; never print an env value. Test and build commands carry `SKIP_ENV_VALIDATION=1`.
- Temporary files: the repository's tests use the system's default temporary directory (no `TMPDIR` override). A script you type yourself (a proof, a content copy for the mutant campaign, a log) writes under `/home/maksym/projects/contrib/the-discipline-program/.feature-dev/1797420113/` (`proofs/`, `tmp/`).
- A command that ends `Terminated`, or with exit 137 or 143, was killed by the memory fence: run it once more unchanged; if it is killed again, finish what does not depend on it and report `blocked` with the command, how long it ran and its last lines. The fence does not move.
- `pkill -f <pattern>` matches the shell that runs it: stop only a process you started, by its pid.
- Command form: never `cd` inside a compound command; absolute paths in every command that names files or globs; the repository is `/home/maksym/projects/contrib/the-discipline-program`.
- `initiatives/**`, `CLAUDE.md` and `.feature-dev/**` never enter a commit.
- The project hook PROD-GUARD refuses `Edit` and `Write` on `prisma/migrations/`, lock files and `.github/workflows/`. This leg changes none of them.

## Resource budget (the step skill's, verbatim)

- **Hard fence:** every heavy command (`next build`, full vitest runs, the route suite, `test:coverage`) runs inside a cgroup ceiling, in the shared slice: `systemd-run --user --scope -q --slice=heavy.slice -p MemoryMax=3G -p MemorySwapMax=1G -- <cmd>`. A breach kills that command (retriable red), never the VM.
- **Shared ceiling:** `heavy.slice` is ONE slice for the fenced commands of every session on the host (`MemoryMax=10G` on this host); never drop `--slice=heavy.slice`.
- **Diet inside the fence:** `NODE_OPTIONS=--max-old-space-size=2048` on build commands, set in the CALLER's environment, which a `--scope` unit inherits (never `-p Environment=...`); vitest capped at `--maxWorkers=2` on the command line; turbo fan-out capped at `--concurrency=1` for multi-package tasks (two Next apps in parallel OOM under the 3G fence).
- **Sequencing:** heavy steps run strictly one at a time: never a build concurrently with a test run, never two agents driving heavy commands at once.

## Concurrency

Stock: no cap on your internal fan-out beyond the skill's own. The sequencing rule of the resource budget holds all the same: agents may run side by side, heavy commands never do, and the mutant campaign runs only while no other agent is alive in the tree.

## Reporting

Your final message is the report the wrapper validates against its schema; its `report` field is the executor's final report, for the planner. You write no pull request body. It carries: the per-task account of the work (every task of the plan with its checkpoint commit, and where each ruling landed); the complete stage-agent roster (implement, review-flow lenses, refuters and breaker, fix pass, test, docs: `agent_type` and count, or INLINE where you ran a stage yourself); round one's candidate count before any cap beside the reported count, the refuted count, and every finding with its bucket and rationale as the triage applied it; the mutant campaign's results (every mutant with its red cases, every restore hash-verified); the verification evidence, every number measured at the FINAL HEAD and how it was taken (the battery, P1 beside the first leg's numbers, P2, P3, or which proof was not taken and why); the report of places that may visibly break under F (plan, "Report": file and line, no fix), corrected by what your builds and proofs showed; the proposal of the owner's hand checklist, about twelve items, adjusted to what you built; every new user-facing string in full (none is expected); every deviation (`fence`, `law`, `read-retry`) with its root cause; any design-change escalation; any blocked point. Declare the branch, the HEAD, clean or dirty, and that no command of yours is still running.
