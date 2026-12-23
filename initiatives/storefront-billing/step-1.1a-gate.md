# Step 1.1a — gate record

**The step.** The access gate and the subscription state machine. Prompt: `step-1.1a-prompt.md`. Mode full, calibre full, stock. Branch `feat/storefront-billing-access-gate` from `main`.

## The go-aheads

- **The question (2026-12-22):** «Даёшь добро на пуш доков этого шага по мере готовности? Это промпты, доска и журнал, отдельными ПР в `main`, которые я сразу мержу», and, at the end of the same message, the push, the pull request and the merge of `chore/local-db-port`.
- **His answer (2026-12-22):** «даю добро на пуш всего в рамках этого шага по готовности. мержить по готовности можешь всё что идёт без моего гейта. а что с моим гейтом - просто создавай ПР».
- **What it covers.** The step's docs, pushed and merged as they are written. The step's code, pushed with its one pull request once it is verified; its merge is his. A release to production is not named and is asked for apart.

## What went out on it

- #504, `chore/local-db-port`: the local database on port 5460. Merged 2026-12-22 as `a693b5cf9`.
- #505, the step's docs, first batch: the prompt, this record, the board, D-7 amended, SB-129. Merged 2026-12-22 as `05915daf0`.
- The step's docs, second batch: the plan gate below, D-25, SB-130 to SB-132, `domain-model.md` §2 and §3. Merged 2026-12-22 as `a38f4ff47` (#506).
- The step's docs, third batch: the spec tests, both reviews and their rulings below, the handoff, D-25 amended, SB-131 widened, SB-133 to SB-138. Merged 2026-12-22 as `c3216b75b` (#507).
- #508, the step's code. Merged 2026-12-23 as `c48bbab0d`, on the word below.

## The plan gate, 2026-12-22

The design and the plan are ratified as written: one pull request, 13 tasks. The roster was whole: one agent for the research, one for the design and the plan. The rulings, all the planner's:

- **The state machine** is ratified with the designer's readings (D-25). The money questions it leaves open are SB-130 and SB-131, and nothing in 1.1a waits for them.
- **Fence extension:** `apps/platform/src/lib/components/{subscription-wall.tsx,subscription-wall.constants.ts,index.ts}`, the platform's home for screen parts shared by modules.
- **The records page stays as it is** (D-11 Q12); the edge is SB-132.
- **A query-count test changes on purpose:** an open session is read with two `session.findUnique` in place of one, because access is decided before the content is loaded. A closed one keeps one.
- **The contract keeps the tree working:** both server builders answer `access: OPEN` from the contract commit on, and each consumer gets the smallest narrowing that compiles.
- **"No `blur`"** reads as "the diff adds none": the completion bar's backdrop has one already and hides no program.
- **The two shapes of today's 404** stay, one for the read and one for the writes.
- **Type checks in the fence** run with `NODE_OPTIONS=--max-old-space-size=2560`; `platform` does not fit the default heap there.
- **New words on the screen**, open to the owner's veto: "Subscription inactive"; "Access to this program is paused. Your profile and records are still available."; "Inactive" on the closed plan's card, "<plan title> · Inactive" on its pill; "<n> active" counts open plans only; "Not saved. Your subscription is inactive."

## The contract and the spec tests, 2026-12-22

- The contract is `186a0c3c4`: types, signatures and stubs, 31 files. The spec tests were written from the design before any code: `1543ede8c` (existing tests aligned) and `2430e8218` (new ones). On the contract 209 were red and 274 green; the planner repeated the run and got the same numbers.
- The implementer may not edit them. It raised no point at the end of the implementation.
- No test reaches the look on a real screen: the lock icon, the colours, the dots of a short plan, the closed plan's title on a phone. They are in the owner's checklist.

## The first review, 2026-12-22

Deep, on the whole branch. The server gate, both reads, both writes and the state machine held; four small defects of the timetable board were fixed, each with a test that is red without its fix. 39 candidates before the cap, 13 reported by the lenses, 11 distinct, 10 of 12 checked claims confirmed; the breaker added two holes in the spec tests and three findings of its own. The planner's rulings on what the review left open:

- **The plan on the screen stays on the screen.** An open plan the athlete is reading stays selected until he picks another one or it leaves the list. If it closes under him, the wall stands in its place. The design let the board move to another open plan without a word. Under the owner's veto.
- **A payment that answers `STALE` is settled by the ledger**, never dropped (D-25, amended).
- **An offline page keeps the program that is already on it** until the athlete is back online. A refetch that fails online replaces it with "Failed to load data".
- **Two spec tests were too weak** and were rewritten by their author: one did not depend on the server's clock, the other would have let two open plans mix their weeks.
- **Fence extension, Markdown only:** `README.md`, `apps/platform/README.md`, `docs/DEPLOY.md`, `docs/adr/0025-code-quality-deferred-decisions.md`, and the READMEs of `infrastructure/payment`, `entities/billing` and `packages/env`. One sentence there became false with this step; the rest names the step after its split.
- To the ledger: SB-133, SB-134, SB-135.

## The second review, 2026-12-22

Deep, by a reviewer with no part in the code, on the branch after the first review's fixes. No content of a closed plan left the server in any of its attacks: bodies, headers, HTML and logs over HTTP, writes in parallel, the exact instants of a boundary, 30,000 random lives of a subscription against a model of its own. 41 candidates before any cap, 17 reported, 16 distinct; 66 mutations, 62 red, and none of the four survivors is a hole. The planner's rulings:

- **A refused write makes every session in the browser's cache stale**, not only the one he wrote to. Until then "Back" to another session of the same plan showed it from the cache for up to 30 seconds, without a request; its bytes had been sent while he was entitled. What stays: the old page can be painted until the answer comes.
- **What a closed plan loads is held by tests**: nothing of its program is read from the database, not only absent from the answer. The code did that already.
- **The boarding rule** is held by a test for an athlete whose past is not hidden, the default.
- **A refetch that fails online** loses the plan the board held, as before the step. No change.
- To the ledger: SB-136 (the coach's alarm about a closed athlete), SB-137, SB-138; SB-39 takes two comments of `.env.example`.

## The handoff, 2026-12-22

**Branch** `feat/storefront-billing-access-gate`, HEAD `af1cbbec4`, one pull request into `main`. The go-ahead given ahead is used for it: the push and the pull request; the merge is the owner's, and a release to production is asked for apart.

**Verified by the planner at that HEAD:** dependency rules, formatting, lint and types of every changed package without a cache, all unit suites, the whole `api-server` suite (3216), the platform build with no billing variable set, the 499 spec tests by file with none skipped, the 32 frozen files unchanged. The built platform was started on the local database and walked in a browser at 1280 and 390 px: a closed plan's timetable answer is its title and nothing else, a refused write stores nothing.

**Not run:** the iOS tests that compare our answers with the old backend, which no longer runs on this machine, and the demo stand's probe, whose plan is archived here. The step touches no code of the iOS API; the import probe ran, 13 of 13.

**The local stack.** `pnpm dev:platform` on this branch, http://localhost:4711/athlete. The athletes share the demo password of the Taskfile (`TDP_DEMO_PASSWORD`). The data and the two switches lie in `.feature-dev/1797955405/hand-check/` (`seed.sql`, `close.sql`, `open.sql`), run with `docker exec -i tdp-platform-db psql -U postgres -d tdp < <file>`.

| Account (`@thedisciplineprogram.com`) | What he has                       |
| ------------------------------------- | --------------------------------- |
| `demo-athlete`                        | one open plan and one closed plan |
| `local-athlete-yivha`                 | one closed plan                   |
| `local-athlete-asa`                   | one plan in the grace period      |
| `local-athlete-ihor`                  | one plan without a subscription   |

**The checklist:**

- [x] `demo-athlete`, desktop: the timetable opens on the open plan; the closed one has a lock and "Inactive"; "1 active".
- [x] The same, pick the closed plan: its title and the wall; no weeks, no days.
- [x] The same at phone width: the title above the row of plans, the wall below; the row scrolls sideways and does not jump back.
- [x] `/athlete/session/cmxyu9zcv00q8qas89tjrde1j` as `demo-athlete`: the title, the way back, the wall.
- [x] `local-athlete-yivha`: the wall at once; records and profile open as usual.
- [x] `local-athlete-asa`: everything opens as usual.
- [x] The same athlete, a session on the screen, run `close.sql`, press "Mark Completed": "Not saved. Your subscription is inactive.", then the wall.
- [x] Run `open.sql`, open the timetable, run `close.sql`, come back to the tab after 30 seconds: the wall stands in place of the same plan.
- [x] `local-athlete-ihor`: nothing has changed for him.

**Under his veto:** the words listed at the plan gate, and the rule that the plan on the screen stays on the screen.

## The owner's look

- **2026-12-23, the wall on both screens:** good, but it leaves the athlete with nothing to do next, since there is no way to pay. He deferred the button himself the same day (SB-139). The pull request does not wait for it.
- **The language, asked the same day:** the English interface over Ukrainian training text is no defect. The platform is English by decision (D-11, Q11). The Ukrainian comes from the local test data: on production no plan name, session or exercise is in Cyrillic, and 5 of 4,308 exercise rows are.
- **2026-12-23, the checklist:** passed. His words: «чек-лист я уже прошёл, можем двигаться к релизу и закрытию шага. доведёшь это до конца без меня? в этой сессии можешь пушить и мержить по готовности всё что нужно».

## The merge and the release, 2026-12-23

- **The go-ahead** is the quote above: the merge of #508, the release and the close-out docs, in this session only.
- **The merge.** Squash, `c48bbab0d`. Outside `initiatives/` its tree is the verified `af1cbbec4` to the byte. Every check on `main` is green.
- **Before the release, on production, read only.** No subscription and no enrollment with one. The code production ran (`ae6414b22`) and the new code were run side by side over the production data: 11 athletes, their timetables and 96 of the 1,007 sessions in them give the same answers but for the new `access` field, which is `OPEN` everywhere.
- **The release.** Admin, marketing, platform, from a clean clone of `c48bbab0d`, one at a time, each checked on its host before the next. No migration, no change of an environment variable. The marketing host answered with the old commit for some seconds after the CLI said "ready", then only with the new one.
- **After it.** The answers of the test athlete, the test coach and the iOS API are the ones taken minutes before the release, but for the commit. In the first minutes after it, 365 requests over the three apps, none answered with a 5xx, and no error in what the apps logged.
- **Not checked on production:** the wall itself, since nobody there has a subscription, and the admin behind sign-in (SB-28).
