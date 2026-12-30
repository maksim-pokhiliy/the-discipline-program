/ai-shared:feature The soft wall of the iOS app and the server half of the web wall (storefront-billing 1.4): an athlete whose subscription is closed gets a text day in place of every training in the iOS app, everybody else gets byte for byte what he gets today, and the platform's API says why a program is closed and which subscription pays for it.

# Step 1.4 — a closed program in the iOS app, and what the web wall needs from the server

Calibre **full**. The planner orchestrates the stages; an agent that reads this file does the one stage it was given, spawns nobody, commits nothing and pushes nothing. This file is a request, not a design: verify its anchors against the tree.

## Mission

1. **The iOS app.** `GET /api/v1/program` knows whether the athlete's access to the program is open. Closed, it answers a normal 200 program day that carries a text and no training. The app is not changed and gets no release.
2. **The web wall.** The screens stay as they are. The server gains what the pay button of 2.3 needs on the wall of a program: why the access is closed, and which of the athlete's subscriptions stands behind that program.

Not yours: any screen, button or text of the web (2.3, SB-139); the coach's false alarm (SB-136, 3.2); enrollments for iOS athletes who have none (SB-11, 4.1); minting identities (SB-12); the iOS repository; the release.

## Read before planning

- `initiatives/storefront-billing/`: `step-1.4-gate.md`; `decisions.md` D-7, D-8, D-9, D-11 (Q12), D-25, D-29 points 4, 5 and 7, **D-32**; `domain-model.md` §3 and §6; `deferred.md` SB-11, SB-12, SB-136, SB-139, SB-146. `initiatives/apex-sunset/charter.md` on the traps of the wire. `docs/adr/0043-*`, `docs/BOUNDED-CONTEXTS.md` (mobile-compat, "Access = Subscription State").
- `packages/api-server/src/authz/enrollment-access.ts` with its tests; `src/endpoints/mobile-compat/**`; `src/endpoints/coaching/mobile-publish/{served-day,links,enrolled-athlete-where}.ts`; `src/endpoints/lms/plan-timetable/**`, `src/endpoints/lms/_shared/session-access.ts`; `src/endpoints/billing/{subscription,own-subscriptions,subscription-now,enrollment-cover}.ts`, `src/mappers/billing/**`; `src/infrastructure/legacy-mobile/**`; `src/test/{published-snapshot,golden-fixture}.ts`.
- `packages/api-routes/src/legacy-shim/**`; `packages/contracts/src/entities/billing/subscription/**`, `entities/lms/{plan-timetable,session-detail,plan-enrollment}/**`; `apps/platform/src/app/api/v1/**` with its tests; `apps/platform/src/lib/components/subscription-wall.tsx` and its users.
- The app, read only, in `/home/claude/the-discipline-program-ios`: `TheDisciplineProgram/Models/Program/**`, `Views/Program/**`, `ViewModels/Program/**`, `Network/**`.
- `.dependency-cruiser.cjs`, the rules that name `mobile-compat`, `lms` and `billing`; `docs/planner-discipline.md`; `docs/runbooks/{appetize-stand,local-stack}.md`.

## Rulings (the owner's are D-7, D-8, D-11 and D-32; the rest are the planner's, 2026-12-30)

### The iOS app

- **R1 — one gate.** Access is decided by `resolveEnrollmentAccess` alone, by the moment of the request and never by the date asked for. Mobile-compat stays Billing-blind: it reads the enrollment through `authz/` as LMS does, and no boundary rule is loosened.
- **R2 — what the text day is.** Status 200 and the same object as an open training day of that athlete's kind (general with `trainingLevel`, individual with `userId`): the date that was asked for, `isRestDay: false`, one training with `trainingNumber` 1, one block named `Subscription inactive` with the one exercise `Program access is paused.` No link, no address, no call to pay, no new status, no new field. The object goes through the same schema as a stored day, so that `isRestDay: false` with a null program cannot come out of it. Say what the app does with `id` and choose one that cannot collide with a stored day or change between two reads of the same date.
- **R3 — every date.** A closed athlete gets the text day on every valid date: past, future, a rest day, a day that was never published.
- **R4 — which program decides.** The plan behind the publish link of a day, and the athlete's enrollment on that plan (link → plan → enrollment → subscription); R5 says which one.
  1. A day of a plan whose enrollment is closed is never served. Of the days that are left for that date the newest is served, by today's order. So an athlete with two programs, one unpaid, still sees the paid one.
  2. The text day comes only when nothing is left to serve for the date, at least one linked plan of his channel is closed for him and none has an open `ACTIVE` enrollment of his. With an open one the answer is today's "no program".
  3. An athlete without an enrollment on the linked plan is served its days, as today (SB-11), and so is one with an enrollment without a subscription.
- **R5 — an enrollment the coach paused or removed (the owner, D-32).** What decides for a plan is the newest enrollment the athlete ever had on it, a removed one included. None, or one without a subscription: the days of the plan are served as today, whatever its status. One with a subscription: `ACTIVE` goes to the gate of R1; paused or removed, the days of the plan are left out and add nothing to the decision of R4.2, so the app says "There is no program for today", as the web, where the program disappears. At most one enrollment of a plan and an athlete is live (the partial unique index), and a new one is created only when none is live, so the live one is always the newest; verify that. The Prisma client hides removed enrollments unless `deletedAt` is asked for by name.
- **R6 — nothing else changes.** For everybody whom R4 and R5 do not name the status, the headers and the body are byte for byte today's, the error of a corrupt snapshot included; a closed athlete never meets that error, because a day that is not served is not read. Signing in, `GET /user`, the catalogs, the password change and the profile know nothing of the wall. `MobileLegacyIdentity.isEnabled` is not used for it, because it signs the athlete out.
- **R7 — the busiest route.** The decision costs one more round trip to the database at most, uses the indexes there are, and has no cache that could show a paid program as closed.
- **R8 — how today's answers are proven.** The golden tests need the old backend, which no longer runs. Before any code the spec tests pin today's answers of the route, body, status and headers, over the matrix of kinds: a general and an individual athlete; a training day, a rest day, no day, a day without content; two links on one date; a foreign id; a bad date. They are green on the code of today and stay green.

### The web wall

- **R9 — why it is closed.** The athlete's list of subscriptions says for a closed one the reason the screen of 2.3 can tell apart: the charge failed and the grace ran out; he cancelled; a period that does not renew is over. It is computed in Billing from the state there is, in one function. Say at the gate what a full refund, a program closed for good, a `FREE` and a `MANUAL` subscription answer, and whether the text of any of them would be untrue.
- **R10 — which subscription.** The same list says which of the athlete's plans each subscription stands behind, by the link that the gate itself reads, `PlanEnrollment.subscriptionId`, and not by the plans of the product: a personal copy has an id of its own. Say what a paused or a removed enrollment answers.
- **R11 — from the wall to the subscription.** Both closed answers, the timetable and the session detail, carry the id of the plan, so that a screen can find its subscription in the list. The session's lacks it today. LMS stays Billing-blind: it answers no reason and no subscription id.
- **R12 — additive.** Every field is new and none changes; the screens that exist look and behave as before.

### All

- **R13 — no migration** is expected. A need for one is a point for the gate.
- **R14 — a way to try it by hand** (the owner walks the checklist): the demo athlete of `task stack:demo` has an individual link; say what brings that athlete into a closed, a paid and a two-program state on a local database, by commands that change the local database alone, and what the runbooks need.
- **R15 — documents that become false** change with the code: `docs/BOUNDED-CONTEXTS.md`, the README of billing, `docs/runbooks/appetize-stand.md` ("The shim's read path never joins the plan at all"), ADR-0043 only by a note if it says otherwise.

## Scope fence

- **Touch:** `packages/api-server/src/authz/**`, `src/endpoints/mobile-compat/**`, `src/endpoints/billing/{subscription,own-subscriptions}.ts` and a new file beside them, `src/mappers/billing/**`, `src/endpoints/lms/_shared/session-access.ts` and its reader of the session detail, `src/test/**`, `scripts/shim-demo-*` for R14; `packages/contracts/src/entities/billing/subscription/**`, `packages/contracts/src/entities/lms/session-detail/**`; `apps/platform/src/app/api/v1/**` for tests only; `apps/platform/src/test/**`; the documents of R15. A direct consumer of a granted change (an importing test, a fixture of a changed type) may change with it and is reported.
- **Do NOT touch:** `packages/api-routes/src/legacy-shim/**`; `endpoints/{cms,iam,coaching}/**`; the screens and components of `apps/platform`; `apps/{admin,marketing,storybook}/**`; `prisma/**`; `shim-golden.integration.test.ts`; `.dependency-cruiser.cjs`; `.github/**`; lockfiles and `pnpm-workspace.yaml`; `initiatives/**`, `CLAUDE.md`; any `.env*`; the iOS repository.

## Sacred

The iOS wire contract and its golden tests: 200 only for success, `yyyy-MM-dd`, 403 signs the athlete out, 404 reads "There is no program for today", `isRestDay: false` with a null program crashes the app · production data · the Billing-blindness of LMS, Coaching and mobile-compat (D-7) · the dep-cruiser context rules · what the web athlete sees today.

## Acceptance (each is a criterion with its edges)

- The pinned answers of R8 are green before and after the change.
- A closed athlete, general and individual, gets the text day of R2 on every date of R3, and it parses by the schema of a stored day; for no input does the wall produce a rest day or a null program.
- Every state of the gate from both sides of its moment: a charge that failed, one second before and after the end of the grace; a one-off period; a cancelled one until its end; expired. A payment opens the same date again with the same body as before the closing.
- Two programs on one date, one closed: the open one is served whichever was published last; both closed: the text; the open one without a day: "no program".
- No enrollment, an enrollment without a subscription: as today on every date. Paused, removed, removed and added again by the coach, removed and bought again, a pause that ended, a deleted plan, each with and without a subscription: the table of D-32.
- Another athlete's closed subscription, or the athlete's own on a plan that is not linked to him, changes nothing.
- Signing in, the user, the catalogs, the password change of a closed athlete are as today.
- The list of subscriptions answers the reason and the plans for every state of R9 and R10; an open one has no reason; no id of another athlete's plan can appear.
- Both closed answers of the web carry the plan's id and still no program.
- At the final HEAD: the vitest projects the diff reaches, the api-server suite, `pnpm check-types`, `pnpm lint`, `pnpm dep:check`, `pnpm format:check`, the platform build.

## Environment and standing constraints

- A cloud container: no Docker daemon, no `task`. `export PATH=/opt/node24/bin:/opt/node22/bin:$PATH` first in every shell. Postgres 16 on 127.0.0.1:5460 with `tdp`, `tdp_test`, `tdp_b_test`, `tdp_shadow`, user and password `postgres`, all throwaway. The api-server suite: `DATABASE_URL=postgres://postgres:postgres@localhost:5460/tdp_test pnpm --filter @repo/api-server test --maxWorkers=2`, one run at a time on one database; the whole of it goes in two shards on two databases (`--shard=1/2`, `--shard=2/2`). While iterating only the affected files. No build beside a test run. Stop only the programs you started; leave no server running.
- The repository is PUBLIC: no secrets, no real data. No request goes to Monobank, Resend, production or the App Store's app; public documentation may be read. No `.env` file but `.env.example` is read, and no variable's value is printed.
- No comments in code; delete those in regions you edit. No signatures of any tool in commits. Commitlint: lowercase subject, body lines at most 100 characters; never `--no-verify` or another skip flag.
- No lock file and no CI file changes; no new dependency without a ruling.
- Artifacts carry no code: paths, names, signatures and criteria in prose.
- Nothing is pushed and no pull request is opened by the run.

## Plan-gate report

Each with a recommendation, never an option list: the decision table of R4 and R5 (days found × enrollments × access → answer); the queries of one request in prose with the index each uses, today's and after; the text day field by field with what the app draws and does with `id`; which answers of today are pinned and how, headers included; the reasons of R9 as a table of states; the shape of the two new answers and who will read them in 2.3; the way of R14; what the owner has to know; anything here the tree contradicts.
