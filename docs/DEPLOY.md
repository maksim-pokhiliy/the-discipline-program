# Deployment Guide

## Architecture overview

The monorepo deploys **three independent Vercel projects** from a single git repository:

| App              | Purpose                                                  | Route prefix                    | Auth                                               | DB access              |
| ---------------- | -------------------------------------------------------- | ------------------------------- | -------------------------------------------------- | ---------------------- |
| `apps/admin`     | Business panel + Marketing CMS (desktop-first)           | `/api/admin/*`                  | NextAuth (ADMIN role)                              | via `@repo/api-server` |
| `apps/marketing` | Public landing pages                                     | `/api/public/*`                 | None                                               | via `@repo/api-server` |
| `apps/platform`  | Coach + Athlete experience (mobile-first) + the iOS shim | `/api/platform/*` + `/api/v1/*` | NextAuth (COACH/ATHLETE); `/api/v1` its own bearer | via `@repo/api-server` |

All three apps share a single PostgreSQL database (Neon) and a single Vercel Blob store.

Each project's **Node.js Version** is a Vercel project setting, not something the repo controls: the apps' `package.json` files carry no `engines` field, so Vercel never reads one. Keep all three on the current LTS (24.x), in step with `engines.node` at the repo root (floor 24, which `pnpm install` enforces on every build and in CI) and with `NODE_VERSION` in the workflows. Vercel discontinued 20.x in October 2026 and the marketing project, still set to it, failed every production build for a week while the live site kept serving the last good deployment; since 2026-10-08 all three projects run 24.x.

### Domains (since the apex cutover, 2026-09-17)

| Domain                              | Project   | Notes                                                                                                           |
| ----------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------- |
| `www.thedisciplineprogram.com`      | marketing | the public site                                                                                                 |
| `platform.thedisciplineprogram.com` | platform  | coach + athlete web                                                                                             |
| `thedisciplineprogram.com` (apex)   | platform  | `/api/v1/*` serves the App-Store iOS app; every other path 308-redirects to `www` (`apps/platform/vercel.json`) |
| `admin.thedisciplineprogram.com`    | admin     | internal console                                                                                                |

Cloudflare is DNS-only for all four records (the apex is a flattened CNAME to Vercel, unproxied). The legacy VPS serves nothing and stays up only as the rollback until P3.3 decommissions it.

## Failure domains

Each app is a separate Vercel deployment with its own URL, build, and runtime. A failure in one app does not take down the others — with one exception:

| Failure                         | Impact                                                                                                                                                                    | Blast radius                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **Database down** (Neon outage) | All three apps lose data access. `/api/health` stays 200, `/api/ready` returns 503.                                                                                       | All apps                              |
| **Blob storage down**           | Image uploads fail. Existing images may still render from CDN cache.                                                                                                      | Admin (upload), all (image rendering) |
| **Admin deploy broken**         | CMS management unavailable. Marketing and Platform continue serving.                                                                                                      | Admin only                            |
| **Marketing deploy broken**     | Public site down. Admin and Platform unaffected.                                                                                                                          | Marketing only                        |
| **Platform deploy broken**      | Athlete/Coach experience down AND the App-Store iOS app down (the apex `/api/v1/*` is served by this project). Admin and Marketing unaffected.                            | Platform only                         |
| **`@repo/api-server` bug**      | Depends on which endpoint is affected. A broken mapper in CMS affects Admin + Marketing but not Platform. A broken LMS mapper affects Platform + Admin but not Marketing. | Context-scoped                        |
| **NextAuth misconfiguration**   | Admin and Platform lose auth. Marketing is unaffected (no auth).                                                                                                          | Admin + Platform                      |
| **Prisma schema drift**         | If a breaking `prisma migrate` migration is deployed, all apps are affected.                                                                                              | All apps                              |

### Key insight

The shared database is the single point of failure. All three apps are independently deployable, but they share one schema and one connection string. A bad migration is the highest-risk deployment action.

## Health endpoints

Every app exposes three operational endpoints (added in 1.5.B):

| Endpoint           | What it checks                     | Healthy response                                       | Unhealthy response                    |
| ------------------ | ---------------------------------- | ------------------------------------------------------ | ------------------------------------- |
| `GET /api/health`  | Process is alive                   | `200 { "status": "ok" }`                               | N/A (if process is dead, no response) |
| `GET /api/ready`   | Database connectivity (`SELECT 1`) | `200 { "status": "ready" }`                            | `503 { "status": "not_ready" }`       |
| `GET /api/version` | Commit SHA + environment           | `200 { "sha": "abc123", "environment": "production" }` | N/A                                   |

Use `/api/ready` for load balancer health checks. Use `/api/version` to verify which commit is live after a deployment.

## Environment variables

Every env var is validated by `@repo/env` (Zod via `@t3-oss/env-nextjs`) when its module loads. For most that happens at boot, and a missing or malformed variable crashes the app on startup, not at request time. The billing variables are validated when the code that uses them first loads, never from `next.config.ts`.

### Required variables

| Variable                        | Scope  | Used by         | Description                                                                                                                                                                                                                                                 |
| ------------------------------- | ------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | Server | All apps        | PostgreSQL connection string (Neon; direct/non-pooler for migrations)                                                                                                                                                                                       |
| `NEXTAUTH_SECRET`               | Server | Admin, Platform | JWT signing secret for NextAuth                                                                                                                                                                                                                             |
| `NEXTAUTH_URL`                  | Server | Admin, Platform | Canonical URL of the app (e.g., `https://admin.example.com`)                                                                                                                                                                                                |
| `NEXT_PUBLIC_APP_URL`           | Client | All apps        | The app's own public URL. Every app needs it to start, only the site uses it: its server reads the content of a page from itself there, so on the site production needs `https://www.thedisciplineprogram.com`, which answers without a redirect            |
| `NEXT_PUBLIC_MARKETING_URL`     | Client | All apps        | Marketing app public URL. The platform sends a buyer from the site back to it after the payment and takes orders only from its origin, so on the platform production needs `https://www.thedisciplineprogram.com`, the host that answers without a redirect |
| `NEXT_PUBLIC_PLATFORM_URL`      | Client | All apps        | Platform app public URL; a Monobank invoice's return and webhook addresses are built from it, so production needs `https://platform.thedisciplineprogram.com` (the apex redirects to `www`, which is the marketing site)                                    |
| `BLOB_READ_WRITE_TOKEN`         | Server | Admin, Platform | Vercel Blob read/write token for file uploads                                                                                                                                                                                                               |
| `MOBILE_PUBLISH_ENCRYPTION_KEY` | Server | Admin, Platform | AES-256-GCM key for the legacy mobile connector token at rest; retiring at P4.1 (ADR-0043)                                                                                                                                                                  |
| `LEGACY_MOBILE_API_BASE_URL`    | Server | Admin, Platform | Legacy Spring backend base URL; nothing calls it for publishing since 2026-10-03 (P4.1a) — still REQUIRED at boot until P4.1b removes the connector                                                                                                         |
| `MOBILE_SHIM_JWT_SECRET`        | Server | Platform        | Signs the bearer token the App-Store iOS app stores for `/api/v1/*` (min 32 chars)                                                                                                                                                                          |

### The secret of the admin and the site

`REVALIDATE_SECRET` is optional, on the admin project and on the marketing project. In production both have the same value. Two things need it:

- **Preview** on the Languages page opens the site in a language that is still off ([ADR-0049](adr/0049-previewing-a-disabled-language.md)). Without the variable on the admin the link answers that the preview is not set up yet. Without it on the site, or with another value there, the site answers 403 and one sentence.
- **Saving a page section** makes the admin tell the site to refresh that page. Without the variable on the admin it does not tell; without it on the site, or with another value there, the site answers 401 and the admin logs it. The save succeeds either way, and because every page of the site renders per request, visitors see the new text all the same.

**The value.** Make it with `openssl rand -base64 32`. It has to be random, because what is signed with it lets its holder test guesses. Store it without a space or a line break at its end: HTTP trims a header, so with such a value the preview works and the refresh never does.

**Outside production** use another value or none. A ticket does not say which environment made it, so with the same value one that was made on a preview deployment opens the preview in production.

**Two addresses have to answer without a redirect**, because a redirect to another host drops the cookie and the bearer token. In production both are `https://www.thedisciplineprogram.com`:

- `NEXT_PUBLIC_APP_URL` of the site. Otherwise a previewed page has its strip and its menu, and an error in place of its content.
- `NEXT_PUBLIC_MARKETING_URL` of the admin. Otherwise a save logs a 401 although the two secrets are equal.

**Redeploy and rollback.** A deployment keeps the variables it was made with, so a rollback to one that is older than the preview is safe: nothing is built again, and while that code is live there is no preview. Redeploy is different: it builds the old commit again with the variables of that moment. Never redeploy a deployment that is older than the preview, because its code writes the secret into an address, and addresses are logged. If it happened, make a new value.

**A new value** works only after both apps are deployed again. It ends every preview that is open; the coach presses Preview again.

**To check the site**, give `curl` the value through a pipe, so that it stands neither in the history nor in the process list:

```bash
read -rs REVALIDATE_SECRET
printf 'Authorization: Bearer %s\n' "$REVALIDATE_SECRET" | curl -sS -H @- 'https://www.thedisciplineprogram.com/api/revalidate?path=/'
unset REVALIDATE_SECRET
```

`{"revalidated":true,"path":"/"}` means that the site has this value. A 401 has three causes: the site has no value, it has another one, or the stored value ends with a space or a line break.

#### Turning the preview on

The order is code, variable, release:

1. **Code.** Merge the code that takes the secret as a bearer token. Nothing changes while the variable is unset.
2. **Variable.** Set it on both projects for Production. The live deployments do not see it. Press Redeploy on neither project between this step and the release.
3. **Release**, in the ordinary order ("Releasing to production" below): admin, marketing, platform. Between the first two the new admin meets the old site: Preview shows the site's 404 and a section save logs a 401. Visitors notice neither.

### Billing variables

All optional, platform only. A purchase with a price above 0, an order from the site, a retry of the stored card and the Monobank webhook need both `MONOBANK_MERCHANT_TOKEN` and `BILLING_ENCRYPTION_KEY`: without either they answer 503 `PAYMENTS_UNAVAILABLE` and write nothing, and the hourly run charges nobody. Everything else works, a free product included.

- `MONOBANK_MERCHANT_TOKEN` is the acquiring `X-Token`. It is trimmed and must then be printable ASCII without spaces; a malformed one fails the import of every billing route. Production takes the merchant token only; the test-mode token is a personal bank credential and belongs in neither preview nor production.
- `MONOBANK_API_URL` defaults to `https://api.monobank.ua`. A value that is not a URL fails the import of every billing route.
- `MONOBANK_WEBHOOK_PUBLIC_KEY` stays unset in deployments: the adapter fetches the key.
- `BILLING_ENCRYPTION_KEY` is the card-token cipher key, base64 of 32 random bytes (D-20): `openssl rand -base64 32`. A malformed one fails the import of every billing route. It is never the value of `MOBILE_PUBLISH_ENCRYPTION_KEY`, each environment has its own, and it stays the same for the life of its database: a card stored under another key does not decrypt, and a letter to a new buyer that is still owed goes out without its link to set a password.
- `CRON_SECRET` lets Vercel call the hourly run ("The hourly run" below). Without it every call answers 401: nobody is charged and no subscription is ended. The admin project has a `CRON_SECRET` of its own for the retention sweep; use another value here. On the platform it opens `/api/cron/billing` and nothing else.

- `RESEND_API_KEY`, `EMAIL_FROM` and the optional `EMAIL_REPLY_TO` send the billing emails as well as the others. Without the first two, or with a malformed address, no money is affected: each email stays owed until its `lapsesAt`, or until what it tells is no longer true, and is not sent after it, and the run says `billing.email.not_configured` once an hour while one is owed. A key that Resend refuses, a malformed one included, does the same to the emails, and the run says `billing.email.sender_refused`. `RESEND_BASE_URL` is for a local mailbox and stays unset in deployments.

`NEXT_PUBLIC_PLATFORM_URL` must be the platform's own host, reached without a redirect: every invoice carries the webhook address built from it, and the billing emails their link to the profile or to set a password. `NEXT_PUBLIC_MARKETING_URL` must be the site's own host in the same way, on the platform project too: an order whose `Origin` differs from it, by `www` or by a scheme, is refused with a 403, and the buyer's browser returns to it with the secret of his order. The letter `NO_PASSWORD` leads to its programs.

#### Turning payments on

The order is migration, code, variables:

1. **Migration.** `20261227225222_storefront_billing_purchases`, `20261228034658_storefront_billing_payments`, `20261228150512_storefront_billing_renewals`, `20261229181203_storefront_billing_emails`, `20261231040827_storefront_billing_orders`, then `20261231144152_storefront_billing_buyer_language`, through the `db-migrate` workflow (`docs/runbooks/db-migrate-dispatch.md`). The last five only add nullable columns, one column with a default (`users."isNameFromPurchase"`), two tables, indexes, foreign keys and enums or their values, and the orders one lets `app_user_invite_tokens."createdByAdminId"` be empty, so the code that is live keeps working on them. The other way round does not work: the new Prisma client names the new `PlanEnrollment` column in every query that reads or writes a whole enrollment, so without the payments migration more than billing fails; without the renewals, the emails or the orders one, billing does, and without the orders one the admin's nightly sweep as well. The last one weighs most: the client names its two columns of `users` in every read of a whole account. Without it nobody can ask for a reset, the pages of an invitation and of a reset fail and set no password, signing out fails, and the admin can neither list the accounts nor repeat an invitation. A sign-in reads only the columns that it needs and still works, so one that works proves nothing about this migration.
2. **Code.** The release below, the platform and the admin together: the nightly sweep that deletes unpaid orders after 30 days and spares the links of new buyers runs in the admin. Without the variables a priced purchase, an order, a retry and the webhook answer 503. A free product needs none of them: one that is on sale with a plan bound to it can be taken as soon as the platform is live.
3. **Variables.** Set `BILLING_ENCRYPTION_KEY`, `MONOBANK_MERCHANT_TOKEN` and `CRON_SECRET` on the platform project for Production, check that it has `RESEND_API_KEY` and `EMAIL_FROM` and that `NEXT_PUBLIC_MARKETING_URL` is the address of the site, then deploy the platform again: a deployment keeps the variables it was made with.

To check, post to the webhook without a signature: `curl -i -X POST https://platform.thedisciplineprogram.com/api/billing/monobank/webhook`. A 503 means that a variable is missing, a 401 that both are read and an unsigned message is refused. Neither writes a row. To check that the platform knows the site, ask as a browser does; 204 is right, 403 means that `NEXT_PUBLIC_MARKETING_URL` of that deployment names another address:

```bash
curl -sS -o /dev/null -w '%{http_code}\n' -X OPTIONS https://platform.thedisciplineprogram.com/api/billing/orders \
  -H 'Origin: https://www.thedisciplineprogram.com' -H 'Access-Control-Request-Method: POST'
```

**No rollback of the platform's code after the first purchase without an account.** The older code does not know the orders: a message of Monobank about one that is open would be taken for an unknown purchase, and its money for nobody's. It cannot read a link to set a password without an issuer either. An admin older than the orders deletes those links 30 days after they end. Fix forward. As long as `app_purchase_orders` is empty, a rollback is free.

**A rollback to code from before step 2.1b.** That code does not know the letter `NO_PASSWORD`, does not ask for a password before a charge, and writes neither the language nor the mark of the name. So it takes work before, during and after.

_Before._ The run owes the letter `NO_PASSWORD` when it finds that an account without a password would be charged. Prisma fails on a value it does not know: one such row that is not settled makes the whole list of owed letters unreadable, so the older code sends no letters at all until that row is settled, and cannot settle it itself. Count them:

```sql
SELECT count(*) FROM app_billing_emails WHERE kind = 'NO_PASSWORD' AND "settledAt" IS NULL;
```

At 0 no letter gets stuck. Otherwise call the run by hand first ("The hourly run" below), which sends them. When the newer code cannot run any more, settle them in the production database; those people then get no letter:

```sql
UPDATE app_billing_emails
SET outcome = 'LAPSED', "settledAt" = now() AT TIME ZONE 'UTC'
WHERE kind = 'NO_PASSWORD' AND "settledAt" IS NULL;
```

_While the older code runs_, whatever that count was:

- **It charges accounts without a password.** Every renewal that is due on one is charged. Only "Disable Cron Jobs" ("The hourly run" below) prevents it, and it stops all other charges, the ends of subscriptions, the reconciliation and the repeated letters with it.
- **All its letters are English**, those owed in Ukrainian too.
- **It keeps no language and does not know the mark of a name.** A purchase that is paid meanwhile leaves no language on the account, and an account that a purchase opens meanwhile gets no mark. A mark that is there already does not help, because that code does not read it: the reset, the repeated invitations and the invitation page print the typed name of every account that a purchase opened and that has no password, whenever it was opened.

_After the newer code is live again_, repair both in the production database, and only then enable the cron jobs: the language of a letter is fixed when the letter is owed, and the run owes letters. The first statement marks the accounts, the second gives each buyer the language of his last payment. They find the account through the purchase, because the address of an order can be corrected later, and a repeat changes nothing:

```sql
UPDATE users u
SET "isNameFromPurchase" = true
FROM app_purchases p
JOIN app_purchase_orders o ON o."purchaseId" = p.id
WHERE p."userId" = u.id
  AND o."isAccountOpened"
  AND NOT u."isNameFromPurchase"
  AND u."deletedAt" IS NULL;

UPDATE users u
SET locale = last.locale
FROM (
  SELECT DISTINCT ON (p."userId") p."userId", o.locale
  FROM app_purchase_orders o
  JOIN app_purchases p ON p.id = o."purchaseId"
  JOIN app_transactions t
    ON t.provider = 'MONOBANK'
    AND t."providerTxId" = p."providerRef"
    AND t.kind IN ('INITIAL', 'ONE_OFF')
    AND t."periodStart" IS NOT NULL
  ORDER BY p."userId", t."createdAt" DESC, o."createdAt" DESC, o.id DESC
) last
WHERE last."userId" = u.id
  AND u."deletedAt" IS NULL
  AND u.locale IS DISTINCT FROM last.locale;
```

#### The hourly run

Vercel calls `GET /api/cron/billing` of the platform's production deployment at the start of every hour (`apps/platform/vercel.json`). What it does, every error it sends and what a person does about it: `packages/api-server/src/endpoints/billing/README.md`, "The hourly run" and "What the log says".

- **The plan.** Vercel's documentation (read 2026-12-28) allows an hourly cron from the Pro plan on; on Hobby the deployment itself fails. Check the plan of the platform's team before the release.
- **The first call.** After the next full hour open the project's Cron Jobs in the Vercel dashboard and "View Logs", or read `vercel logs requests` ("Releasing to production" below). A 200 comes with the line `billing.run.completed`; `isPaymentsAvailable` is `true` when the token and the key are both read. A 401 means that `CRON_SECRET` is missing in that deployment. A redirect means that the call never reached the route: Vercel does not follow it.
- **By hand**, at any time and as often as you like. With both variables set it charges the rows that are due, and it sends the emails that are owed. The value goes through a pipe, so that it stands neither in the history nor in the process list:

  ```bash
  read -rs CRON_SECRET
  printf 'Authorization: Bearer %s\n' "$CRON_SECRET" | curl -sS -H @- https://platform.thedisciplineprogram.com/api/cron/billing
  unset CRON_SECRET
  ```

- **When it stands still** nothing tells of it, so look at that log. A subscription that renews itself stays open and unpaid for as long as no run comes. The next run charges one period, never the missed ones; when it comes more than 48 hours late, that period starts at the payment.
- **To stop it** without a deployment, use "Disable Cron Jobs" on the same page. Then nothing is charged, ended or reconciled until it is enabled again, and of the emails only the first try after an answer is left.
- **No rollback of the platform's code after the first attempt to charge**, a declined or failed one too. The attempt writes a `Purchase` of kind `RENEWAL`, and the code before step 1.3a cannot read it: the starts and the webhook of those athletes fail. Fix forward. As long as `app_purchases` holds no row of that kind, a rollback is free. The code of step 1.3a reads what 1.3b writes: it takes an attempt of the athlete's own for a charge of the run, and owed emails wait.

#### Function duration

The webhook, `POST /api/platform/athlete/purchases`, `POST /api/platform/athlete/subscriptions/[subscriptionId]/retry`, `GET /api/cron/billing`, and of the orders of the site `POST /api/billing/orders`, `POST /api/billing/orders/status` and `GET /api/billing/orders/[orderId]/pay` export `maxDuration = 300`; no other route sets one. The slowest webhook adds up to about 180 s: 35 s for Monobank's key, 35 s for the status, then two transactions of up to 40 s and 70 s, waiting for a connection included. A transaction that waits for the athlete's lock is cut after 30 s and answers 503, so parallel messages of one athlete do not pile up behind a long delivery. Whether the plan of the Vercel project allows 300 s has not been tried; the first deployment shows it. A webhook that is cut off is not lost: Monobank repeats it, and the athlete's next priced start or the hourly run applies what is paid.

The limits of a purchase start add up to more than 300 s. It first works at most five earlier purchases, each up to 35 s for the status and 110 s for two transactions, and then makes at most three rounds over the open pages in its way, each page up to 80 s (status, removal, status again) and the same two transactions. That takes many unfinished purchases and a Monobank that answers at the last moment every time. In an outage it is short: the first failed status read ends the work on earlier purchases after 35 s, and the start then ends with the first failed read of a page in its way (35 s, also when the sale is refused) or with a failed new invoice (10 s). A start waits at most 4 s for the athlete's lock when it claims its purchase.

A start that is cut off loses no payment. What it recorded stays, a transaction that was open rolls back, and the next start or a webhook goes on from there. Cut off while it opens an invoice, it leaves a purchase that blocks the next start for 30 s; the page of that invoice was never shown to anyone.

An order of the site waits for one new invoice only, up to 10 s; cut off there, it leaves an order whose page nobody saw. The question about its state answers from the database and asks Monobank afterwards, 35 s for the status and the same two transactions. `pay` is a start of the signed-in athlete, with the same limits.

A retry works through the same earlier purchases and pages as a start and then makes one charge, up to 10 s for the call and 35 s for the status. Cut off after the call, it leaves a charge without an outcome, which the run asks about.

The start, the cancel, the retry, the webhook and the routes of an order send owed emails after their answer, within the same function: no new one begins after 30 s, and one takes at most 10 s. An email that is cut off stays owed, and the run sends it.

Once 100 s have passed, the run starts no question, and once 150 s have passed, no charge or check. The orders of the site come after the checks and take no new one after 30 s of their own. The longest one is a charge of a row without a card that meets a confirmation page past its hour. It ends the page (up to 85 s: removal, status, one transaction), reads the invoice of the purchase that may hold the card and settles that purchase, its delivery included (up to 145 s), and only then charges and settles the charge (up to 85 s). With its own transactions between them that is more than the 150 s that are left, and more than `maxDuration` as a whole, so a run could be cut off at 300 s when Monobank and the database both answer at the last moment. That loses nothing: a charge is recorded before its call, and the next run goes on from there. The emails come last: they take at most 60 s, and none begins once 270 s have passed.

### Build-time variables

| Variable                | Purpose                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| `SKIP_ENV_VALIDATION`   | Set to `1` to bypass Zod validation during build (CI uses dummy values) |
| `VERCEL_GIT_COMMIT_SHA` | Auto-injected by Vercel; exposed via `/api/version`                     |

### Per-app env usage

- **Marketing** — `next.config.ts` validates `@repo/env/base` + `@repo/env/sentry`; through `@repo/api-server` it also loads `blob` (the `ops` subpath) and `email` (the contact form). It no longer reaches `mobile-publish`: storefront-billing 0.5 moved the legacy token cipher out of the api-server `utils` barrel.
- **Admin** — `next.config.ts` validates `@repo/env/base` + `@repo/env/auth` + `@repo/env/sentry`; through `@repo/api-server` it also loads `blob`, `email` and `mobile-publish` (the `coaching` subpath).
- **Platform** — `next.config.ts` validates `@repo/env/base` + `@repo/env/auth` + `@repo/env/sentry` + `@repo/env/mobile-publish` + `@repo/env/mobile-shim`; through `@repo/api-server` it also loads `blob` and `email`. Its billing routes also load `monobank` and `billing`, which `next.config.ts` never imports, and `email` only when a billing email is sent.

Each app has its own `.env.local` for local development. The `packages/api-server` directory has its own `.env` for Prisma CLI commands and tests.

## CI pipeline

GitHub Actions CI (`.github/workflows/ci.yml`) runs 6 parallel jobs on every PR and push to `main`:

| Job            | What it does                                                                             |
| -------------- | ---------------------------------------------------------------------------------------- |
| `check-types`  | `pnpm check-types` — TypeScript across all packages                                      |
| `lint`         | `pnpm lint` — ESLint across all packages                                                 |
| `dep-check`    | `pnpm dep:check` — dependency-cruiser boundary rules (enforces `BOUNDED-CONTEXTS.md` §8) |
| `format-check` | `pnpm format:check` — Prettier check on `**/*.{ts,tsx,md,json}`                          |
| `test`         | `pnpm test` — Vitest with a fresh `postgres:16-alpine` service container                 |
| `build`        | `pnpm build` — full production build with dummy env vars                                 |

Concurrency: newer pushes to the same ref cancel in-flight runs.

The test job uses a local Postgres container (not the Neon dev database) for isolation and determinism.

## Releasing to production

The three Vercel projects are not connected to the repository (since 2026-11-30): a push builds
nothing, and Redeploy in the dashboard rebuilds the commit that is already live. A release is three
CLI deployments from a clean clone of `main`, one app at a time.

1. **Clone; never deploy from a working tree.** The CLI uploads whatever is on disk, untracked and
   gitignored files included. It skips only what `.vercelignore` matches and its own fixed list,
   which holds `.env.local` and `.env.*.local` but not a plain `.env`.

   ```bash
   git clone --depth 1 --branch main https://github.com/maksim-pokhiliy/the-discipline-program.git release
   cd release
   ```

2. **Deploy each project from the clone's root.** The project's Root Directory setting picks the
   app. The project id is on the project's settings page and the team id on the team's; both are
   also in `apps/<app>/.vercel/project.json` of a checkout that was linked once. Adding `--dry` lists the files that would be uploaded and
   creates nothing.

   ```bash
   VERCEL_ORG_ID=<team id> VERCEL_PROJECT_ID=<project id> vercel deploy --prod --yes
   ```

3. **Order: admin, marketing, platform.** The platform goes last because the apex serves the iOS
   app from it. Check `/api/version` and `/api/ready` on the app's host before starting the next
   one. The CLI sends the clone's Git metadata and Vercel fills `VERCEL_GIT_COMMIT_SHA` from it, so
   the version endpoint names the commit of the clone. A host can answer with the old commit for some
   seconds after the CLI reports the deployment ready: ask again before calling it a failure. The
   release is then read twice: `vercel logs --environment production --since 15m` holds what the
   app logged, and `vercel logs requests` with the same options holds every response with its
   status.

**Without the CLI**, as on 2027-01-02 from a cloud session: one call of Vercel's
`POST /v13/deployments` per project, in the same order and with the same checks between them, with
`target: "production"` and a `gitSource` of type `github` that names the organization, the
repository, `ref: "main"` and the commit in `sha`. Vercel takes the files from GitHub, so no clone is
needed, and the version endpoint names that commit.

Choosing the project by the two variables skips the CLI's link step. The CLI connects a repository
only when it creates a new project, so these deployments leave the projects unconnected.

Migrations are separate: the `db-migrate` workflow applies them
(`docs/runbooks/db-migrate-dispatch.md`).

## Rollback procedure

### Vercel instant rollback

Vercel keeps every deployment immutable. To roll back:

1. Open the affected app's Vercel dashboard.
2. Find the last known-good deployment in the deployment list.
3. Click the three-dot menu and select "Promote to Production".

This is instant (seconds, not minutes) — no rebuild required.

On the Hobby plan only the previous production deployment can be restored this way, and after a
rollback Vercel stops assigning the production domains to new deployments until one is promoted
(Vercel's documentation, read 2026-12-17; not tried here).

### Database rollback

There is **no automated database rollback**. Prisma does not generate down-migrations. Rollback options:

1. **Forward-fix:** Write and apply a corrective migration.
2. **Point-in-time recovery:** Neon supports branching and PITR. Restore from a branch taken before the bad migration.
3. **Prevention:** The repo is on `prisma migrate` (ADR-0042, supersedes ADR-0019). Production migrations apply via `.github/workflows/db-migrate.yml` (`migrate deploy` against `PRODUCTION_DATABASE_URL`, gated by the GitHub `production` environment) — review the migration in the PR before it merges.

### Rollback checklist

1. Verify which commit is live: `curl https://<app-url>/api/version`
2. Check database connectivity: `curl https://<app-url>/api/ready`
3. If app-only issue: Vercel instant rollback to previous deployment.
4. If the platform has tried to charge a renewal, even without success: do NOT roll it back to code from before step 1.3a ("The hourly run" above).
5. Before a rollback of the platform to code from before step 2.1b: settle the owed letters `NO_PASSWORD`, and disable the cron jobs, or that code charges accounts without a password. After the newer code is live again: run the two repairs first, then enable the cron jobs, because the language of a letter is fixed when it is owed ("Turning payments on" above).
6. If database issue: do NOT roll back the app without first assessing schema compatibility. A rolled-back app may not work with a forward-migrated schema.

## Deployment topology

```
                    +-----------+
                    |   Neon    |
                    | PostgreSQL|
                    +-----+-----+
                          |
              +-----------+-----------+
              |           |           |
        +-----+---+ +----+----+ +----+-----+
        |  Admin  | |Marketing| | Platform |
        | Vercel  | | Vercel  | |  Vercel  |
        +----+----+ +----+----+ +----+-----+
             |            |           |
             +---+--------+----+------+
                 |              |
           +-----+----+  +-----+-----+
           |Vercel Blob|  |  NextAuth |
           | (uploads) |  | (JWT/session)|
           +-----------+  +-----------+
```

## Security headers

All three apps serve identical security headers via `vercel.json` (added in 1.5.A):

- `Strict-Transport-Security`: 2 years + includeSubDomains + preload
- `X-Content-Type-Options`: nosniff
- `Referrer-Policy`: strict-origin-when-cross-origin
- `X-XSS-Protection`: 0 (modern browsers, CSP is the real protection)
- `Permissions-Policy`: camera, microphone, geolocation, browsing-topics all disabled

`Content-Security-Policy` is **not** in `vercel.json` — it's set per-request in middleware (`apps/*/src/proxy.ts` → `@repo/api-routes/csp`, nonce-per-request) so it can carry a dynamic nonce; its `frame-ancestors` replaces a static `X-Frame-Options`. Marketing additionally allows `images.unsplash.com` in `img-src` (seed data). See `docs/runbooks/vercel-json.md`.

## Local development

```bash
pnpm install          # Install all dependencies + generate Prisma client
task stack:up         # Local Postgres 17 (docker compose) — the target of dev servers, tests and migration rehearsals
pnpm dev              # Start all three apps in dev mode (Turbo parallel)
pnpm --filter admin dev    # Start only admin
```

Each app needs a `.env.local` file. See the "Required variables" table above for what each app needs. The `packages/api-server/.env` file must contain `DATABASE_URL` for Prisma CLI commands. Point every `DATABASE_URL` at the local stack (`task stack:env` prints the lines; `docs/runbooks/local-stack.md`) — Neon URLs belong to Vercel environments.
