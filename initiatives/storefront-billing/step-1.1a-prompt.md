# Step 1.1a — the access gate and the subscription state machine (storefront-billing P1)

Invoke the `/feature` skill with everything below as its argument (calibre: **full**) and
run its pipeline: research → design and plan (STOP at the plan gate and report to the
PLANNER session that spawned you, not the repository owner) → the contract and the spec
tests, which the planner has written by other agents while you wait → implement → internal review
with its one fix pass → a committed local branch. Nothing is pushed and no pull request is
opened by you or by any agent under you: the run ends on the local commit, and the planner
publishes on the owner's go-ahead. This file is skill INPUT, not a plan override; where it
pins a live-verified fact, trust it over guessing, and verify anchors against the tree.

## Mission

An athlete whose subscription has ended must not receive the program: not blurred, not
hidden by the page, but absent from every response the server sends him. Today nothing reads
the subscription at all. `PlanEnrollment.subscriptionId` exists since the W0 migration and
no code branches on it.

One delivery branch, these deliverables:

1. **The state machine of a subscription**, a pure module: the states, the events, the next
   state with the dates it carries, and a refusal for every pair that has no transition.
2. **`resolveEnrollmentAccess` in `authz/`**: for an active enrollment, `OPEN` or `CLOSED`,
   from the subscription behind it and the clock. The only reader of subscription state
   outside Billing.
3. **The athlete reads gated by it**: the timetable, the session detail, and the shared check
   in front of the two athlete writes (a performed session, a benchmark result).
4. **The wall on the platform**: a closed plan stays in the athlete's list of plans with a
   message in place of its weeks, and a session of a closed plan shows the same message.

Not yours: anything that takes or moves money, a purchase, a cancel, "my subscriptions", any
HTTP route under a billing path, the Monobank seam and its environment (1.1b); the webhook
and the enrollment side effects (1.2); renewals, the cron, emails (1.3); the iOS shim (1.4);
the renew button and the full wall page (2.3); any coach or admin screen (3.1, 3.2). No
migration.

## Read before planning

- `initiatives/storefront-billing/domain-model.md` §2, §3, §8, §10; `decisions.md` D-2, D-5,
  D-6, D-7 with its amendment of 2026-12-22, D-11 (Q4, Q8, Q12), D-13, D-15, D-17, D-20;
  `docs/adr/0044-*.md`; `docs/BOUNDED-CONTEXTS.md` §8 and every line that names
  `subscriptionId`.
- `packages/api-server/src/endpoints/billing/README.md`, `packages/contracts/src/entities/billing/**`,
  `packages/api-server/src/mappers/billing/**`, `packages/api-server/src/test/billing-helpers.ts`,
  `packages/api-server/src/test/schedule-helpers.ts`.
- `packages/api-server/src/authz/**`; `packages/api-server/src/endpoints/lms/plan-timetable/**`,
  `session-detail/**`, `_shared/session-access.ts`, `performed-session/**`, `benchmark-result/**`,
  `plan-enrollment/admin.ts`.
- `packages/contracts/src/entities/lms/{plan-timetable,session-detail}/**`.
- `apps/platform/src/app/api/platform/athlete/**`, `apps/platform/src/lib/api/**`,
  `apps/platform/src/lib/hooks/{use-plan-timetable,use-athlete-session-view}.ts`,
  `apps/platform/src/modules/plan-timetable/**`, `apps/platform/src/modules/athlete-session/**`.
- `packages/errors/src/**`, `packages/api-client/src/client-error-mapping.ts`.
- `.dependency-cruiser.cjs` (the context rules), `docs/planner-discipline.md`,
  `docs/runbooks/local-stack.md` ("Writing an api-server test"),
  `~/.claude/skills/_shared/rules.md` (the manifesto).

## Live-verified facts (read from the tree on 2026-12-22)

- **Three places decide what an athlete may read, and each asks only for an `ACTIVE`
  enrollment.** `lmsPlanTimetableApi.getTimetable` (`findMany` with `timetableInclude`, which
  loads every week, day and session of every plan at once), `assertAthleteCanRead` inside
  `session-detail.ts` (it runs after the whole session was loaded), and
  `assertSessionReachableByAthlete` in `_shared/session-access.ts`, whose only callers are
  `performed-session/admin.ts` and `benchmark-result/admin.ts`. No other athlete route
  (`movements`, `one-rm-records`, `profile`, `profile-axes`, `records`) serves the content of
  a plan; `records` shows the athlete's own past results and stays open (D-11, Q12).
- **The timetable contract has no notion of access.** `planTimetableViewSchema` is `planId`,
  `planTitle`, `todayWeekIndex`, `landingWeekIndex`, `weeks`; the session detail response is
  `{ session, blocks }`.
- **The athlete routes admit three roles.** `withAthleteAuth` passes `ATHLETE`, `COACH` and
  `HEAD_COACH` (`packages/api-routes/src/auth-wrappers.ts`), so a coach who rides a plan reads
  through the same functions.
- **A billing key read at import takes the platform down.** `@repo/env/billing` and
  `@repo/env/monobank` validate on their first import; `BILLING_ENCRYPTION_KEY` and the
  `MONOBANK_*` variables are not in Vercel yet (SB-39). Today only
  `endpoints/billing/card-token-cipher.ts` and `infrastructure/payment/index.ts` import them.
  Neither the gate nor anything `@repo/api-server/lms` loads may reach either module.
- **`endpoints/billing/` has no barrel and `packages/api-server/package.json` exports no
  `./billing`.** The dep-cruiser rules stop LMS, Coaching and the shim from importing
  `endpoints/billing`, `mappers/billing` and `infrastructure/payment`; `authz/` is exempt on
  purpose.
- **Refusals on the client.** `ERROR_CODES` holds no code of a closed subscription;
  `ForbiddenError` is 403 / `FORBIDDEN` and takes `details`, which the client's error mapping
  keeps.
- **The platform's queries** go through TanStack Query with a default `staleTime` of thirty
  seconds. The athlete pages render on the client: no server component reads the plan.
- **Production today** holds no subscription and no product binding, and no enrollment names a
  subscription (counted 2026-12-22), so on the day of the release every athlete stays open.
- The board picks its first plan as the first one with weeks
  (`plan-timetable-board.tsx`, `defaultPlan`), and the rail prints the number of its items
  followed by "active".

## Rulings this step is built on (planner 2026-12-22, inside the contour the owner accepted the same day)

- **R1 — the server decides, on every request, and a closed answer carries no program.** For a
  closed plan the timetable response holds the plan's id, its title and the fact that it is
  closed: no week, day, session, title of a session, date or count. For a session of a closed
  plan the response holds the plan's title and the same fact. The content is not loaded and
  then dropped where a query can avoid loading it. The page never receives something it must
  hide: no blur, no `display: none`, no flag beside the content. The owner's words: paid
  content must not reach the browser of a user without a subscription at all.
- **R2 — the shape is a discriminated union** on one field (`access`, `OPEN` or `CLOSED`), in
  both responses, so a reader cannot touch `weeks` or `blocks` before it has asked. Bring the
  contract to the gate with every consumer listed.
- **R3 — the gate's rule.** Its input is an enrollment that is `ACTIVE` and not deleted; a
  paused or removed one never reaches it and behaves as today (absent from the timetable, 404
  on a session).

  | Subscription behind the enrollment                     | Access |
  | ------------------------------------------------------ | ------ |
  | none (`subscriptionId` null: coach-granted)            | OPEN   |
  | `ACTIVE`, auto-renewing                                | OPEN   |
  | `ACTIVE`, not auto-renewing, `now < currentPeriodEnd`  | OPEN   |
  | `ACTIVE`, not auto-renewing, `now >= currentPeriodEnd` | CLOSED |
  | `PAST_DUE`, `now < graceEndsAt`                        | OPEN   |
  | `PAST_DUE`, `now >= graceEndsAt`, or no `graceEndsAt`  | CLOSED |
  | `CANCELED`, `now < currentPeriodEnd`                   | OPEN   |
  | `CANCELED`, `now >= currentPeriodEnd`                  | CLOSED |
  | `EXPIRED`                                              | CLOSED |

  Two rows refine D-7. A one-off period, a `MANUAL` grant and a `FREE` trial end by the clock,
  not by the cron that later writes `EXPIRED`. An auto-renewing subscription past its period
  end stays open until its charge has an outcome, because the charge runs on our own schedule
  and a paying athlete is not closed by our delay. The clock is a parameter, never read inside
  the rule.

- **R4 — a lapse never edits the enrollment**, neither an expiry nor a completed cancel (D-7 as
  amended). Nothing in this step writes to `PlanEnrollment`.
- **R5 — the enrollment decides, not the role.** The gate adds no role check. "Coaches are
  never gated" (D-7) speaks of the coach's and the admin's own surfaces, which do not call the
  gate; a coach who rides a plan is an athlete there.
- **R6 — a stranger learns nothing new.** Someone without an active enrollment on the plan gets
  the same 404 as today, and so does an athlete who asks for a session hidden before his
  boarding. Only an athlete who is enrolled and closed is told so.
- **R7 — the writes are refused, not swallowed.** A performed session or a benchmark result on
  a closed plan writes nothing and answers a 403 the client can tell from any other 403. The
  default is a new code in `ERROR_CODES`; bring the name, its class and every place that lists
  the codes to the gate. An athlete whose page was open when the period ended sees the
  message of R9, not a generic failure.
- **R8 — the state machine.** Pure, no Prisma, no environment, no clock of its own, its home in
  `endpoints/billing/` where 1.1b and 1.2 will call it. The events and transitions are
  `domain-model.md` §2's: a paid purchase (also from `CANCELED` and `EXPIRED`, on the same
  row), a paid renewal (from `ACTIVE`, and from `PAST_DUE` inside the grace), a declined
  renewal, the end of the grace, a cancel by the athlete, the end of a period for a
  subscription that does not renew and for a cancelled one. The new period's start and end come
  in with the event: how a period is computed from a payment is 1.2's and 1.3's. The grace is
  two days (D-11, Q4) from the declined charge, one named constant. Every pair of state and event
  without a transition is refused by a typed outcome, and a repeated event never moves a
  subscription twice. Say at the gate which dates each transition sets and clears
  (`currentPeriodStart`, `currentPeriodEnd`, `graceEndsAt`, `canceledAt`, `endedAt`), row by
  row, and what a cancel does to a subscription that is `PAST_DUE`.
- **R9 — the wall.** English, like the platform (D-11, Q11). Title: "Subscription inactive".
  Body: "Access to this program is paused. Your profile and records are still available." No
  button, no price, no link: the renewal arrives with 2.3. One component serves the timetable
  and the session page, built from the theme as its neighbours are (the empty state is the
  nearest sibling).
- **R10 — the list of plans.** A closed plan stays in the switcher and in the rail and can be
  selected. The board opens on an open plan whenever there is one. A closed plan is marked in
  the list by more than colour, shows no progress and is not counted as active. Bring the
  mark and its words to the gate.
- **R11 — the documents that become false.** `docs/BOUNDED-CONTEXTS.md` (the §8 row and the
  lines that say nothing branches on the column) and `endpoints/billing/README.md`.

## Scope fence

- **Touch:** `packages/api-server/src/authz/**`; `packages/api-server/src/endpoints/billing/**`
  (the state machine, its tests, the README); `packages/api-server/src/endpoints/lms/{plan-timetable,session-detail,performed-session,benchmark-result,_shared}/**`;
  `packages/api-server/src/test/**` where a fixture is missing;
  `packages/contracts/src/entities/lms/{plan-timetable,session-detail}/**` and, if the gate's
  vocabulary needs a home, one place in `packages/contracts/src/entities/` you name at the
  gate; `packages/errors/src/**` and `packages/api-client/src/client-error-mapping.ts` with
  their tests, for R7; `apps/platform/src/modules/{plan-timetable,athlete-session}/**`,
  `apps/platform/src/lib/{api,hooks}/**`, `apps/platform/src/app/api/platform/athlete/**`;
  `docs/BOUNDED-CONTEXTS.md`. A direct consumer of a granted change (an importing test, a
  barrel, a fixture) may change with it, recorded as a `fence` deviation in your report.
- **Do NOT touch:** `packages/api-server/prisma/**`; `packages/api-server/src/endpoints/mobile-compat/**`
  and `apps/platform/src/app/api/v1/**`; `packages/api-server/src/endpoints/{coaching,cms,iam}/**`;
  `packages/api-server/src/infrastructure/**`; `packages/env/**`; `.dependency-cruiser.cjs`
  (the carve-out for billing routes is 1.1b's, SB-42); `apps/{admin,marketing,storybook}/**`;
  `.github/**`, lockfiles, `pnpm-workspace.yaml` (no new dependency); `initiatives/**`,
  `CLAUDE.md`; any `.env*` file.
- **Secrets.** Never read `apps/*/.env.local`, `packages/api-server/.env` or any `.env*`;
  never print an env value.

## Sacred (charter)

The iOS wire contract (`/api/v1/*`, untouched, its golden tests green) · production data (you
write to none) · athlete navigation stays free (athlete-core D-LAYERS): the gate shifts no
date, touches no record and no profile · the dep-cruiser context rules.

## Acceptance gates (verify yourself at your final HEAD)

- Vitest, fenced: `--project platform`, `--project contracts`, `--project ui`,
  `--project api-routes`, `--project api-client` (`packages/errors` has no test project), each
  with `--maxWorkers=2`; then the api-server suite through `task test:api`.
- `pnpm check-types`, `pnpm lint` on the clean committed tree, `pnpm dep:check`,
  `pnpm format:check`; then the pre-push gate of this repository: `pnpm dep:check`, then
  `pnpm exec turbo run lint check-types --filter="...[origin/main]" --concurrency=1`.
- The platform build, fenced, once with the billing variables absent from its environment and
  `SKIP_ENV_VALIDATION` unset for them, or, where the build cannot be run that way without an
  env file, an import test that loads `@repo/api-server/lms` with no billing variable and no
  skip flag and does not throw. Say at the gate which one and why.
- Grep gates: no import of `@repo/env/billing`, `@repo/env/monobank` or
  `card-token-cipher` is reachable from `authz/` or `endpoints/lms/`; no file outside
  `endpoints/billing/`, `mappers/billing/`, `authz/`, tests and fixtures reads the
  `subscription` relation or branches on `subscriptionId`; no `blur` in the platform's plan and
  session modules.
- Behaviour the spec tests will hold. Another agent writes them from your plan before any code
  exists, so each line here becomes an acceptance criterion with its edge and error cases, and
  you turn the tests green without touching them: every row of R3's table,
  with the instant of the boundary on both sides; a closed plan's response holds none of the
  seeded week, day and session values (compare the serialized body, not the type); an open plan
  beside a closed one is served whole; a stranger's 404 is byte-equal in shape to today's; a
  closed athlete's performed session and benchmark result leave no row (the one-rep-max row of
  a load result included); an enrollment without a subscription is open; the whole transition
  table of R8, every refused pair included, and an event applied twice; the board opens on the
  open plan when the first plan of the list is closed; the wall renders in both places and the
  week navigation, the progress and the log controls do not.
- The branch's file list holds no file under `initiatives/`, no `CLAUDE.md`, no
  `.feature-dev/`.
- Propose in your final report the owner's hand checklist (where, then what to see; about eight
  items), for a local stack where one athlete rides an open plan, one in grace and one closed.

## Databases

- No migration, so the shared local stack is yours for the run: `tdp-platform-db` on
  127.0.0.1:5460, up and migrated. The api-server suite runs on `tdp_test` through
  `task test:api`, one run at a time (SB-30). Leave the rows of `tdp` alone: the planner seeds
  it for the owner's look.
- Port 5432 and every other container on the host belong to other projects.
- Start no server: no `next dev`, no `next start`.

## Standing constraints

- The repository is PUBLIC: no secrets, no athlete data, no production rows in any committed
  file; synthetic fixtures only.
- No comments in code; delete comments in regions you edit. A directive a tool reads is not a
  comment.
- Each `.tsx` file exports exactly one React component; no hex colour outside the theme's
  palette; no px dimensions in flex or card sizing beyond the named constants the modules
  already use.
- Commitlint: lowercase subject, body lines at most 100 characters, long bodies through
  `git commit -F`; never `--no-verify`; no signatures or attribution lines anywhere; no
  Cyrillic in any command that contains `git commit` or `gh pr`.
- The branch is `feat/storefront-billing-access-gate`. The planner cuts it from `main` after the
  plan gate and commits the contract and the spec tests on it; you continue there. The
  repository squash-merges, so the branch is never stacked on another. You push nothing and open
  no pull request.
- A cross-package change that leaves an intermediate tree red is one commit with a per-layer
  body, never a bypassed hook (`docs/planner-discipline.md`, (e)).
- The implement agents write and you commit each checkpoint they leave before your next
  spawn, then re-verify file presence after every subagent round; you never write code
  yourself to have something to commit. Nothing of value sits uncommitted while any subagent
  may still be alive. When you have nothing to do but wait for a sub-agent, end your turn
  with a one-line interim report (branch, HEAD, dirty or clean, which sub-agent runs); the
  planner resumes you, and that pause is never the end of the run.
- Each helper returns its whole report as its last message, never as a report file.
- Resource fence: every heavy command inside `systemd-run --user --scope -q
--slice=heavy.slice -p MemoryMax=3G -p MemorySwapMax=1G -- <cmd>`, builds with
  `NODE_OPTIONS=--max-old-space-size=2048` in the caller's environment, vitest
  `--maxWorkers=2` on the command line, turbo `--concurrency=1`, one heavy command at a
  time, `SKIP_ENV_VALIDATION=1` on test and build commands except where the gate above says
  otherwise. The run is stock: no cap on your internal fan-out beyond the skill's own.
- End every turn declaring where you left the tree (branch, clean or dirty, last commit).

## Plan-gate report

Bring, each with your recommendation and never as an option list: the contract of the two
responses and every consumer (R2); how a closed plan's weeks and a closed session's blocks stay
unloaded (R1); where the gate's rule, its input type and its clock live, and what each of the
three callers selects for it (R3); the transition table with its dates (R8); the refusal of the
writes and what the open page does with it (R7, R9); the mark of a closed plan and every new
string in full (R9, R10); the proof that the platform boots without the billing variables; the
acceptance criteria that carry the behaviour listed above, none left out; the sentences of the
two documents (R11);
whether one pull request holds; anything in this file the tree contradicts. The artifacts carry
no code: paths, signatures, strings and criteria in prose, a declaration at most.
