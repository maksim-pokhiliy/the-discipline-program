# Runbook — local stack

Every dev server, every test run and every migration rehearsal on a laptop targets this stack.
Dev Neon is a read-only reference for what the preview environment shows; it is not a test target
(storefront-billing D-14, 2026-09-25). Production is reachable only through the deliberate,
commented-out lines in the env files and the `db-migrate.yml` workflow (ADR-0042).

## What the stack is

- `docker-compose.yml` at the repo root, compose project `tdp-platform`, one service: `db`,
  `postgres:17-alpine`, container `tdp-platform-db`, bound to `127.0.0.1:5460`, data in the named
  volume `tdp-platform_db-data`, memory capped at 512 MB.
- Three databases, created on the first boot by `docker/db/init/01-databases.sql`:
  - `tdp` — the dev servers and every manual test;
  - `tdp_test` — the api-server integration suite (`task test:api`);
  - `tdp_shadow` — Prisma's shadow database for `pnpm db:migrate` (`prisma migrate dev`).
- Postgres **17**, not 16: production Neon runs 17.5, and a production dump restores into this
  container without a version dance (PG16 `pg_restore` cannot read PG17 custom-format dumps —
  apex-sunset learned this the hard way). CI stays on `postgres:16-alpine` as the floor, so a
  migration that only works on 17 still fails there.
- Credentials are `postgres` / `postgres` — the same placeholder CI uses; `scripts/check-secrets.mjs`
  knows the pattern, so the URL may appear in tracked files.

## First run

```bash
task stack:reset    # docker compose down -v && up --wait; migrate deploy into tdp + tdp_test; seed tdp
task stack:env      # prints the two env lines below
```

Put the printed lines into `packages/api-server/.env` (Prisma CLI + the api-server suite),
`apps/platform/.env.local`, `apps/admin/.env.local` and `apps/marketing/.env.local`. Keep the Neon
line commented above the local one — that is the only way back to reading preview data. Then
`pnpm dev`, or one app at a time.

```
DATABASE_URL="postgres://postgres:postgres@localhost:5460/tdp"
SHADOW_DATABASE_URL="postgres://postgres:postgres@localhost:5460/tdp_shadow"
```

Who can sign in after the seed:

| Account                                                           | Password             | Where                                                    |
| ----------------------------------------------------------------- | -------------------- | -------------------------------------------------------- |
| `dev-coach@thedisciplineprogram.com`                              | `password12345`      | platform `/coach`                                        |
| `dev-admin@thedisciplineprogram.com`                              | `password12345`      | admin `/`                                                |
| `demo-athlete@thedisciplineprogram.com` (after `task stack:demo`) | `demo-athlete-12345` | platform `/athlete`, iOS shim `POST /api/v1/auth/signin` |

`task stack:demo` runs `scripts/shim-demo-seed.ts` against `tdp`: a demo coach, the demo athlete
with a legacy identity, an archived plan with an `INDIVIDUAL` publish link and 64 published days
(`docs/runbooks/appetize-stand.md` describes the universe). Override the password with
`task stack:demo TDP_DEMO_PASSWORD=<value>` — and keep using the same value, the script rewrites
the hash on every run.

## Every day

| Command              | What it does                                                            |
| -------------------- | ----------------------------------------------------------------------- |
| `task stack:up`      | starts the container and waits for the health check; idempotent         |
| `task stack:down`    | stops it; the volume and its data stay                                  |
| `task stack:migrate` | `migrate deploy` into `tdp` and `tdp_test` — after pulling a migration  |
| `task stack:seed`    | re-seeds `tdp` (wipes domain data: plans, enrollments, products, users) |
| `task stack:reset`   | drops the volume and rebuilds everything from the migration history     |
| `task stack:psql`    | psql on `tdp`                                                           |
| `task stack:logs`    | tails Postgres                                                          |
| `task test:api`      | the api-server suite against `tdp_test` (serial, about 2.5 min)         |
| `task test`          | the whole root suite; passes `tdp_test` to the api-server files as well |

Every task passes `DATABASE_URL` on the command line. Prisma's dotenv and `process.loadEnvFile`
both refuse to override a variable that is already exported, so a task can never drift to whatever
`.env` holds — the `Environment variables loaded from .env` notice Prisma prints is informational.
`packages/api-server/.env.test` is read by nothing.

Measured 2026-09-29 on the owner's WSL box: `task test:api` = 173 files / 2090 tests in about 2 min 30 s
(2 min 08 s before the residue guard of SB-20). The same suite took about ten minutes against dev Neon.

A port clash (`5460` already bound) is solved by `task stack:up TDP_DB_PORT=5461`; pass the same
value to `task stack:env` and every other `stack:*` task, and to `task test:api`. The variable goes
AFTER the task name: a Taskfile variable outranks the environment, so `TDP_DB_PORT=5461 task …`
silently keeps 5460 (verified 2026-09-28). The compose file receives the value from the task.

## Writing an api-server test

The suite runs one file at a time, each in its own process, against the database `DATABASE_URL`
names. Since SB-20 (storefront-billing, PR #404, 2026-09-29) it passes twice on one database and in
any file order, and after a run every table holds what it held before. `src/test/setup.ts` keeps it
that way; these are the rules it enforces.

- **The target must be a test database.** The setup refuses to run unless `DATABASE_URL` uses the
  postgres scheme, carries no `host` parameter, names a loopback host, exactly one path segment and
  a database called `test` or ending in `_test`; the refusal says what to run instead and prints no
  part of the URL. `task test:api`, `task test`, `task test:watch` and `task test:coverage` pass
  `tdp_test`; a bare `pnpm test` or `pnpm --filter @repo/api-server test` takes the URL of
  `packages/api-server/.env`, which is the dev database, and is refused before a single statement
  reaches it.
- **A file leaves no rows behind.** The setup counts the rows of every table of the client's
  schema before the file is collected and again after its last hook, and fails the file that grew
  a table; the message names the table with both counts. Rows written at module scope or in a
  `describe` body count. A shrink does not fail the file, so a test may remove rows it did not
  create. Cleanups returned from a `beforeAll` and file-scoped fixtures run before the count. The
  guard does not run for a file whose every test is skipped (SB-33).
- **`cleanup(...)` deletes in reverse argument order.** List a parent before its children (the
  user, then its plans), so that the child goes first. The helper logs a refused delete and goes
  on; the census then names the table.
- **The three marketing page tables** (`marketing_locales`, `marketing_pages`,
  `marketing_page_sections`) belong to the protocol of
  `src/endpoints/cms/pages/__fixtures__/marketing-pages-state.ts`: capture in `beforeAll`, clear,
  seed through `seedSectionsWithOverrides`, restore the capture in `afterAll`. The clear leaves
  what a fresh migration leaves: no page, no section and the default locale `en` alone, which it
  re-creates. `seedSectionsWithOverrides(overrides, locale)` seeds every page and section in one
  locale (English when the locale is omitted) and creates a non-default locale's row first. The
  restore rewrites every column of the three tables and verifies itself.
- **One user holds the head-coach role.** A test that needs a head coach calls
  `takeHeadCoachSlot()` before it creates one and `releaseHeadCoachSlotAfter(slot, teardown)` for
  its teardown, demoting its own head coach first inside the teardown. The setup also fails a file
  after which the holders of the slot (id and `updatedAt`) differ from before.
- **One run per database at a time.** Two concurrent runs corrupt each other's captures and fight
  over the head-coach slot (SB-30).
- **Every file opens the database**, the pure unit files included: the stack must be up, and the
  baseline costs about 0.12 s per file. A locked table fails the file at import after 5 s.
- **An interrupted run skips every teardown** (vitest runs no `afterAll` on Ctrl-C). A run
  interrupted inside a cms file leaves the three marketing page tables cleared; `tdp_test` holds
  nothing of value, so recreate it: `dropdb`, `createdb`, `task stack:migrate` (with
  `TDP_DB_PORT=<port>` after the task name for another port).

## Authoring a migration

`pnpm db:migrate --name <change>` uses `tdp_shadow`; the separate Neon shadow branch ADR-0042
describes is no longer needed. Afterwards run `task stack:migrate` so `tdp_test` carries the new
migration too, or the next `task test:api` fails on the schema gap.

`migrate dev` is interactive and stops on a data-loss warning. A migration that needs hand-written
SQL (a guard, a data conversion) starts from the non-interactive diff instead:

```bash
pnpm --filter @repo/api-server exec prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url postgres://postgres:postgres@localhost:5460/tdp_shadow \
  --script
```

On a tree whose migrations match its schema the command prints only
`CREATE EXTENSION IF NOT EXISTS "citext";` — a known artefact of `0_init`. Delete that line from a
generated migration.

How Prisma applies a file (probed 2026-09-28, Prisma 6.1.0, Postgres 17):

- A file without transaction-control statements applies atomically; a failing statement leaves
  only the failed `_prisma_migrations` row.
- A `RAISE EXCEPTION` inside a `DO` block reaches the `migrate deploy` output verbatim, so a guard
  can say what it found.
- An explicit `BEGIN; … COMMIT;` around the file masks the real error, and the pair Prisma emits
  around an enum swap commits everything before it. Remove every `BEGIN` and `COMMIT` by hand.
- A failed migration blocks later applies until `prisma migrate resolve --rolled-back <name>`.

## Rehearsing against a production snapshot

The container's own client tools are PG17, so a Neon dump and its restore stay inside one version:

```bash
# dump — read-only on production; the DIRECT (non-pooler) URL is read from .env.prod in-process,
# so it reaches neither the screen nor the shell history
PGURL="$(env -u DATABASE_URL_PROD node -e "process.loadEnvFile('.env.prod'); process.stdout.write(process.env.DATABASE_URL_PROD)")" \
  docker compose exec -T -e PGURL db sh -c 'pg_dump "$PGURL" -Fc --no-owner --no-privileges' \
  > ~/tdp-prod-$(date +%F).dump
chmod 600 ~/tdp-prod-$(date +%F).dump
# restore into a fourth database in the same container
docker compose exec -T db createdb -U postgres prod_snap
docker compose exec -T db pg_restore -U postgres -d prod_snap --no-owner --no-privileges < ~/tdp-prod-$(date +%F).dump
# rehearse the pending migration on a CLONE, so the snapshot stays reusable
docker compose exec -T db createdb -U postgres -T prod_snap rehearsal
DATABASE_URL=postgres://postgres:postgres@localhost:5460/rehearsal pnpm db:deploy
docker compose exec -T db dropdb -U postgres rehearsal
```

Drop the snapshot with `docker compose exec -T db dropdb -U postgres prod_snap` when done. The dump
holds real athlete data: it stays on this machine, and it is never the `DATABASE_URL` of a dev server
or a test run.

## Provider webhooks from the internet (Monobank, storefront-billing 0.2+)

Mono posts invoice and subscription events to the `webHookUrl` we register, so the platform dev
server on 4711 needs a public HTTPS address. `cloudflared` (installed 2026-09-25 as
`~/.local/bin/cloudflared`, release 2026.9.3 from GitHub) gives two options:

- **Quick tunnel** — `task stack:tunnel` (`cloudflared tunnel --url http://localhost:4711`) prints
  a random `https://<words>.trycloudflare.com` address, no account needed, new address every run.
  **It does not work from the owner's network:** `api.trycloudflare.com` times out on TCP (both
  IPv4 and IPv6, verified 2026-09-25) while `api.cloudflare.com` and the tunnel edge
  (`region1.v2.argotunnel.com:7844`) answer normally. Try it on another network; do not debug it.
- **Named tunnel (created 2026-09-25)** — `tdp-local`, id `d05202b4-77ef-4c24-8454-239e88c82314`, routed to
  `mono-dev.thedisciplineprogram.com` (a CNAME on the `thedisciplineprogram.com` zone in Vladyslav's Cloudflare
  account). The origin certificate and the tunnel credentials live in `~/.cloudflared/` on the owner's box
  and are never committed. Run it whenever a provider must reach this machine:

  ```bash
  task stack:tunnel                     # platform dev server: https://mono-dev.thedisciplineprogram.com -> localhost:4711
  task stack:tunnel TDP_TUNNEL_PORT=3999  # the spike's webhook receiver (mono-spike.mjs webhook:listen)
  ```

  Verified end to end the same day: a probe through the hostname reached a local receiver, and mono's webhooks
  arrived with a valid `x-sign`. `cloudflared` warns about ICMP proxy permissions on WSL; ignore it. To recreate
  from scratch: `cloudflared tunnel login` (browser, pick that zone) → `cloudflared tunnel create tdp-local` →
  `cloudflared tunnel route dns tdp-local mono-dev.thedisciplineprogram.com`. Delete the DNS route and the
  tunnel when the initiative closes.

`NEXTAUTH_URL` stays `http://localhost:4711` — webhooks carry no session, and Next's
`allowedDevOrigins` only concerns browser asset requests, not server-to-server POSTs. The platform builds an
invoice's webhook address from `NEXT_PUBLIC_PLATFORM_URL`, so set it to the tunnel's address in
`apps/platform/.env.local` and restart the dev server while Monobank has to reach it. The return address of
a purchase by a signed-in athlete is built from it too. A buyer who came from the site returns to
`NEXT_PUBLIC_MARKETING_URL`, which stays `http://localhost:4710`: only his own browser opens it.

### Checking a payment end to end

The check pays an invoice in Monobank's test mode and follows it to the athlete's program. No money
moves: test mode takes any card number that passes the Luhn check, with any expiry and CVV.

**Variables**, all in `apps/platform/.env.local`; restart the dev server after a change:

| Variable                   | Value                                                                      |
| -------------------------- | -------------------------------------------------------------------------- |
| `MONOBANK_MERCHANT_TOKEN`  | the test-mode token, and only that one                                     |
| `BILLING_ENCRYPTION_KEY`   | a key of your own: `openssl rand -base64 32`                               |
| `NEXT_PUBLIC_PLATFORM_URL` | the tunnel's address, `https://mono-dev.thedisciplineprogram.com`, no path |

The merchant token of the business cabinet never goes into this file: with it a local purchase takes
real money. The test-mode token is a personal bank credential of its owner and stays in his local
file (D-26). For this check `MONOBANK_API_URL` and `MONOBANK_WEBHOOK_PUBLIC_KEY` stay unset, and
`NEXTAUTH_URL` stays on localhost.

**Prepare.**

1. `task stack:up`, `task stack:migrate`, the platform dev server, and `task stack:tunnel` in a
   terminal of its own.
2. Ask the webhook through the tunnel, without a signature:

   ```bash
   curl -i -X POST https://mono-dev.thedisciplineprogram.com/api/billing/monobank/webhook
   ```

   401 is the right answer: the tunnel reaches the server and both variables are read. 503 means that
   the token or the key is missing, 502 from Cloudflare that no dev server listens on the port.

3. Have a product with an active price in `UAH` (admin, product form) and an `ACTIVE` plan with at
   least one week (platform, `/coach`). No screen binds a plan to a product yet, so do it in
   `task stack:psql`; `JOIN` enrolls the buyer into the plan, `COPY` gives him a copy:

   ```sql
   INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt")
   VALUES ('c' || substr(md5(random()::text), 1, 24), '<product id>', '<plan id>', 'JOIN', now());
   ```

**Pay.** No screen starts a purchase yet either. Sign in as an athlete at `http://localhost:4711` and
run this in the browser's console, with the id of the price:

```js
const response = await fetch("/api/platform/athlete/purchases", {
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
  body: JSON.stringify({ priceId: "<price id>", autoRenew: true }),
});
await response.json();
```

Open the `pageUrl` of the answer and pay. Monobank then sends the browser to the tunnel's address,
where the athlete is not signed in; go on at `http://localhost:4711`.

**What a finished check looks like.** Within seconds of the payment, in `task stack:psql`:

```sql
SELECT stage, "deliveredAt" FROM app_purchases ORDER BY "createdAt" DESC LIMIT 1;
SELECT kind, "amountCents", "paidAt", "periodStart", "periodEnd" FROM app_transactions ORDER BY "createdAt" DESC LIMIT 1;
SELECT status, "autoRenew", "currentPeriodEnd", "cardToken" IS NOT NULL AS "hasCard" FROM app_subscriptions ORDER BY "updatedAt" DESC LIMIT 1;
SELECT "eventKey", "processedAt", error FROM app_billing_webhook_events ORDER BY "receivedAt" DESC LIMIT 5;
SELECT count(*) FROM app_billing_webhook_events WHERE payload::text ~ '"cardToken": "[^[]';
```

- the purchase is `PAID` and has a `deliveredAt`;
- one transaction, `INITIAL` for the auto-renewing form and `ONE_OFF` for the other, with its period;
- the subscription is `ACTIVE`; in the auto-renewing form it renews and has a card;
- every event has a `processedAt` and no `error`, and the last query counts 0: no stored body holds a
  card token;
- the plan is in the athlete's timetable at `/athlete`. A copy is a plan of its own, and its first week
  starts on the Monday of this week.

**When it does not finish.** An event without `processedAt` names its reason in `error`, and a server
that was down gets no event at all. Monobank repeats a delivery only a few times. Starting any priced
purchase as the same athlete applies what is paid; for the product he has just paid that start answers
409 `PAYMENT_PROCESSING` once.

A full refund in Monobank's cabinet, if the test merchant offers one, closes the access and adds a
`REFUND` transaction. No refund message has been captured yet, so keep the payload of the first one, without
personal data, and compare it with "Returned money" in `packages/api-server/src/infrastructure/payment/README.md`.

Afterwards set `NEXT_PUBLIC_PLATFORM_URL` back to `http://localhost:4711`: password reset and invite
links are built from it too.

## Trying a renewal and a decline by hand (a local Monobank and mailbox)

Monobank's test mode cannot decline a card. `packages/api-server/src/test/monobank-stub.ts` is a small
server that stands in for it: it creates and reads invoices, serves a page with "Pay" and "Decline",
charges a stored card, answers the statement and sends signed messages. `resend-stub.ts` beside it
stands in for Resend: it takes the emails and shows them, so none leaves the machine. Nothing in the
product knows of either, only `MONOBANK_API_URL` and `RESEND_BASE_URL` point at them. Both listen on
`127.0.0.1` alone, refuse `NODE_ENV=production`, need no tunnel, no real token and no real key. Invoices
and emails live in their memory: after a restart of the local Monobank begin again with a new purchase.

**1. Start them**, each in a terminal of its own (ports 4714 and 4715; another one goes after the file's
name):

```bash
pnpm --filter @repo/api-server exec tsx src/test/monobank-stub.ts
pnpm --filter @repo/api-server exec tsx src/test/resend-stub.ts
```

Each prints its address and those of its commands. The first has three: the outcome of the next charge, the
outcome of the next press of "Pay", and the return of a payment. The second has one, the answer to the next
email; at its own address a browser lists the emails, the newest first.

**2. Variables**, all in `apps/platform/.env.local`. Then start the platform with
`pnpm --filter platform dev`, or restart it:

| Variable                   | Value                                        |
| -------------------------- | -------------------------------------------- |
| `MONOBANK_API_URL`         | `http://127.0.0.1:4714`                      |
| `MONOBANK_MERCHANT_TOKEN`  | any word, `local`; never a real token        |
| `BILLING_ENCRYPTION_KEY`   | a key of your own: `openssl rand -base64 32` |
| `NEXT_PUBLIC_PLATFORM_URL` | `http://localhost:4711`                      |
| `CRON_SECRET`              | any word, `local-cron-secret` below          |
| `RESEND_BASE_URL`          | `http://127.0.0.1:4715`                      |
| `RESEND_API_KEY`           | any word, `local`; never a real key          |
| `EMAIL_FROM`               | any address, `no-reply@example.com`          |

**3. A product to buy.** `task stack:migrate`, `task stack:demo`, then once in `task stack:psql`. It makes
a product of 1 UAH for four weeks over the demo plan and prints the id of its price:

```sql
WITH product AS (
  INSERT INTO app_products (id, slug, title, description, "updatedAt")
  VALUES ('c' || substr(md5(random()::text), 1, 24), 'local-renewal', 'Local renewal', 'For the local check', now())
  RETURNING id
), price AS (
  INSERT INTO app_prices (id, "productId", "amountCents", currency)
  SELECT 'c' || substr(md5(random()::text), 1, 24), id, 100, 'UAH' FROM product
  RETURNING id
), plan AS (
  UPDATE lms_training_plans SET status = 'ACTIVE' WHERE name = 'Shim Stand Demo Plan' RETURNING id
), binding AS (
  INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt")
  SELECT 'c' || substr(md5(random()::text), 1, 24), product.id, plan.id, 'JOIN', now() FROM product, plan
)
SELECT id AS "priceId" FROM price;
```

**4. Buy it.** Sign in at `http://localhost:4711` as `demo-athlete@thedisciplineprogram.com`, run the
request of "Pay" above in the browser's console with that price id and `autoRenew: true`, open the
`pageUrl` of the answer and press "Pay". The mailbox holds "Payment received: Local renewal".

**5. Look at the rows** after this and after every later step:

```sql
SELECT status, "currentPeriodEnd", "graceEndsAt", "nextChargeAt", "endedAt", "cardToken" IS NOT NULL AS "hasCard" FROM app_subscriptions;
SELECT kind, stage, "startedBy", "failureCode", "expiresAt" FROM app_purchases ORDER BY "createdAt";
SELECT kind, outcome, "failureCode", "createdAt", "lapsesAt" FROM app_billing_emails ORDER BY "createdAt";
```

Now: `ACTIVE` with a card and an end four weeks ahead, one purchase `NEW`, `PAID`, one email `ACTIVE`,
`SENT`.

**6. The two moves** that the next steps repeat. Time passes when the dates go back, all of them
together: those of the subscription, of its payments, of the purchases and of the emails, whose keys and
facts hold dates as well. Set `gap` in the first line and paste the whole block into `task stack:psql`:

```sql
\set gap '25 hours'
BEGIN;
UPDATE app_subscriptions
SET "currentPeriodStart" = "currentPeriodStart" - :'gap'::interval,
    "currentPeriodEnd" = "currentPeriodEnd" - :'gap'::interval,
    "graceEndsAt" = "graceEndsAt" - :'gap'::interval,
    "nextChargeAt" = "nextChargeAt" - :'gap'::interval,
    "canceledAt" = "canceledAt" - :'gap'::interval,
    "endedAt" = "endedAt" - :'gap'::interval
WHERE provider = 'MONOBANK';
UPDATE app_transactions
SET "periodStart" = "periodStart" - :'gap'::interval,
    "periodEnd" = "periodEnd" - :'gap'::interval,
    "paidAt" = "paidAt" - :'gap'::interval
WHERE provider = 'MONOBANK';
UPDATE app_purchases
SET "createdAt" = "createdAt" - :'gap'::interval,
    "expiresAt" = "expiresAt" - :'gap'::interval,
    "deliveredAt" = "deliveredAt" - :'gap'::interval,
    "checkedAt" = "checkedAt" - :'gap'::interval;
UPDATE app_billing_emails
SET "createdAt" = "createdAt" - :'gap'::interval,
    "lapsesAt" = "lapsesAt" - :'gap'::interval,
    "firstTriedAt" = "firstTriedAt" - :'gap'::interval,
    "triedAt" = "triedAt" - :'gap'::interval,
    "settledAt" = "settledAt" - :'gap'::interval,
    "eventKey" = CASE WHEN "eventKey" LIKE '%Z'
      THEN left("eventKey", -24) || to_char(right("eventKey", 24)::timestamp - :'gap'::interval, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      ELSE "eventKey" END,
    facts = (
      SELECT jsonb_object_agg(key, CASE WHEN key LIKE '%At' AND jsonb_typeof(value) = 'string'
        THEN to_jsonb(to_char((value #>> '{}')::timestamp - :'gap'::interval, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        ELSE value END)
      FROM jsonb_each(facts)
    );
COMMIT;
```

The hourly run is one call; Vercel makes it in production and nobody makes it here:

```bash
curl -sS -H "Authorization: Bearer local-cron-secret" http://localhost:4711/api/cron/billing
```

It answers the counts of the run. A 401 means that `CRON_SECRET` differs or is not set.

**7. A decline.** Choose the outcome of the next charge, let `4 weeks 2 hours` pass, call the run:

```bash
curl -sS -X POST http://127.0.0.1:4714/stub/next-charge -d '{"kind":"DECLINED","failureCode":"59"}'
```

`charges.declined` is 1. The row is `PAST_DUE`, `graceEndsAt` is 48 hours and `nextChargeAt` 24 hours after
the call; a purchase `RENEWAL`, `CLOSED`, `59`, started by `RUN`, was added. The run sent the email
"Payment failed: Local renewal", which names both hours.

**8. "Try again with this card".** No screen has the button yet. Choose the same decline again and run this
in the browser's console:

```js
const read = async () =>
  (await (await fetch("/api/platform/athlete/subscriptions")).json()).subscriptions.find(
    ({ productTitle }) => productTitle === "Local renewal",
  );
const post = async (action) => {
  const { id } = await read();
  const response = await fetch(`/api/platform/athlete/subscriptions/${id}/${action}`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
  });
  return response.json();
};
await post("retry");
```

The answer is `DECLINED`. `(await read()).retriesLeft` went from 5 to 4. The purchase is `RENEWAL`, `CLOSED`,
`59`, started by `ATHLETE`; the dates of the row did not move and no email came. Choose the decline and
repeat the last line once more: 3 are left.

**9. A confirmation.** Choose `{"kind":"CHALLENGE"}` and repeat the line: `CONFIRM`, with the `pageUrl` of the
local Monobank and `expiresAt` an hour ahead. Once more hands the same page back. Open it in another tab and
press "Pay": the row is `ACTIVE` again, its end is four weeks after the old end, `nextChargeAt` is empty, and
the mailbox holds "Renewed: Local renewal". "Decline" there counts as one more declined attempt.

**10. A page past its hour.** Repeat step 7: a new grace begins, with 5 attempts. Choose
`{"kind":"CHALLENGE"}`, try again as in step 8 and leave the page alone. A run now changes nothing: the
purchase is `CLAIMED`. Let `61 minutes` pass and call the run: the purchase is `CLOSED`, `CHALLENGE`, 4 attempts
are left, and nothing was charged, because the automatic repeat is not due yet.

**11. The repeat.** Choose the decline, let `25 hours` pass, call the run. One more `RENEWAL`, `CLOSED`, `59`
of the `RUN`; the row is still `PAST_DUE` and its `graceEndsAt` did not move by the call. The email is "Your
access is about to close: Local renewal". With `{"kind":"PAID"}` in place of the decline the row is `ACTIVE`
again, its end is four weeks after the old end, not after the call, and the email is "Renewed".

**12. The end**, after a declined repeat. Let `25 hours` pass again and call the run. `ended` is 1, no charge is
made, the row is `EXPIRED` with `endedAt` equal to its former `graceEndsAt`, and it has no card. The email is
"Your access is closed: Local renewal". A further call changes nothing.

The local Monobank does not remove a charge that waits for its confirmation, so the page of step 10 can still
be paid now: the row is `ACTIVE` from the payment on, for four weeks and without a card.

**The other emails** of the same product:

- `await post("cancel")` on a row that renews: "Cancelled: Local renewal". Such a row takes no new purchase
  before its cancel;
- "Ending on" with the date: buy with `autoRenew: false`, let the time pass until `currentPeriodEnd` is two days
  ahead (`26 days` for one period) and call the run. `reminders` is 1;
- "No more renewals: Local renewal": buy with `autoRenew: true`, let the same time pass and archive the plan:

  ```sql
  UPDATE lms_training_plans SET status = 'ARCHIVED' WHERE name = 'Shim Stand Demo Plan';
  ```

  Call the run. `notices` is 1, the row no longer renews and has no card. Set the plan back to `ACTIVE`
  afterwards:

  ```sql
  UPDATE lms_training_plans SET status = 'ACTIVE' WHERE name = 'Shim Stand Demo Plan';
  ```

**The other outcomes** go to the same address. A choice holds for one charge, of the run or of step 8, and
a charge without a choice is paid.

| Body                                     | What the local Monobank does                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `{"kind":"PAID"}`                        | takes the money, answers and sends the message                                        |
| `{"kind":"DECLINED","failureCode":"59"}` | declines with that code, answers and sends the message                                |
| `{"kind":"CHALLENGE"}`                   | answers `processing` with the address of its page, where the charge can still be paid |
| `{"kind":"HTTP_STATUS","status":503}`    | answers that status, 400 to 599, and makes no invoice                                 |
| `{"kind":"NO_ANSWER"}`                   | takes the money and cuts the connection; only the statement and the status tell of it |
| `{"kind":"PAID_MESSAGE_LOST"}`           | takes the money and answers, and sends no message                                     |

A message that the platform did not take is a warning `monobank_stub.message_refused` or
`monobank_stub.message_not_delivered` in the terminal of the local Monobank; it is not sent again. An email
that the mailbox did not take stays in `app_billing_emails` without an outcome, and a run ten minutes later
sends it.

Afterwards stop both and take `MONOBANK_API_URL` and the three email variables out of
`apps/platform/.env.local`.

## Buying without an account by hand (the local Monobank and mailbox)

The site's dialog and its page after the payment do not exist yet, so the terminal stands in for them.
Start the two local servers, the platform and the product as in steps 1 to 3 of the section above. One
more variable goes into `apps/platform/.env.local`: `NEXT_PUBLIC_MARKETING_URL`, `http://localhost:4710`.
The site itself need not run: the browser comes back to its address after the payment, and an error page
there is what you should see.

**1. The commands of a terminal** (bash). Put the price id of the product in the first line:

```bash
PRICE_ID='<price id>'
order() {
  curl -sS -X POST "http://localhost:4711/api/billing/orders$1" \
    -H 'Origin: http://localhost:4710' -H 'Content-Type: application/json' -d "$2"
  echo
}
start() {
  order '' '{"priceId":"'"$PRICE_ID"'","autoRenew":true,"name":"Local Buyer","email":"'"$1"'","locale":"en"}'
}
status() { order /status '{"secret":"'"$1"'"}'; }
next_page() { curl -sS -X POST http://127.0.0.1:4714/stub/next-page -d '{"kind":"'"$1"'"}'; echo; }
run() { curl -sS -H 'Authorization: Bearer local-cron-secret' http://localhost:4711/api/cron/billing; echo; }
```

The `Origin` line is what a browser on the site sends. With the address of any other page the platform
answers 403. The limits by caller and by email address need the Redis store of a deployment and do not
apply here.

**2. Look at the rows** after every step, in `task stack:psql`:

```sql
SELECT id, stage, email, "isAccountOpened", "failureCode", "purchaseId" FROM app_purchase_orders ORDER BY "createdAt";
SELECT kind, stage, "failureCode" FROM app_purchases ORDER BY "createdAt";
SELECT kind, outcome, "failureCode", "lapsesAt" FROM app_billing_emails ORDER BY "createdAt";
SELECT u.email, t."expiresAt", t."consumedAt" FROM app_user_invite_tokens t JOIN users u ON u.id = t."userId" ORDER BY t."createdAt";
```

**3. A stranger buys.**

```bash
start buyer@example.com
```

The answer is `PAGE` with a `pageUrl`. Before the payment there is an order `OPEN` and nothing else: no
account, no purchase. Open the page in a browser and press "Pay". The browser ends at
`http://localhost:4710/purchase?secret=…`. Copy the secret out of the address bar:

```bash
SECRET='<secret>'
status "$SECRET"
```

`RECEIVED`, with the program, the amount, the end of the access and `hasPassword: false`. The order is `PAID`
and `isAccountOpened`, a purchase of the same id is `PAID`, and the mailbox holds "Payment received: Local
renewal" with the button "Set your password". Do not open its link yet.

**4. The address had a mistake.**

```bash
order /email '{"secret":"'"$SECRET"'","email":"right@example.com"}'
```

`FIXED` with the new address. The letter comes there with a new link, and the link of the first letter
opens "Invite no longer valid".

**5. The letter again.**

```bash
order /letter '{"secret":"'"$SECRET"'"}'
```

`SENT`; again only the newest link works. That was the third letter of this account in 24 hours, so the same
command now answers 429, and so does the button of step 6 for this account.

**6. A dead link.** Start and pay for `late@example.com` as in step 3, then let the 72 hours of its link
pass:

```sql
UPDATE app_user_invite_tokens t
SET "createdAt" = t."createdAt" - interval '73 hours', "expiresAt" = t."expiresAt" - interval '73 hours'
FROM users u
WHERE u.id = t."userId" AND u.email = 'late@example.com';
```

Its link opens "This link no longer works" with the button "Send a new letter". Press it: "Check your
inbox", and the mailbox holds a letter whose link opens "Set your password". Set one: you are signed in, and
the program is there.

**7. A declined payment.** `start declined@example.com`, press "Decline" on the page and ask with the
secret of that address. The first answer can still be `CHECKING`, because the platform asks Monobank only after
it; the next one is `NOT_PAID` with what the dialog needs to begin again. The order stays `OPEN` with
`failureCode` 59, for an hour, and there is no account.

**8. A lost message.**

```bash
next_page PAID_MESSAGE_LOST
start lost@example.com
```

Press "Pay". Nobody told the platform of the money: the order is `OPEN`. `status` with the secret answers
`CHECKING` and then `RECEIVED`, because the question itself settles the order. When the buyer never comes
back, the hourly run does it. Do the same for `lost-run@example.com`, ask nothing, let the hour of the page
pass and call the run:

```sql
\set gap '61 minutes'
\set buyer 'lost-run@example.com'
UPDATE app_purchase_orders
SET "createdAt" = "createdAt" - :'gap'::interval, "checkedAt" = "checkedAt" - :'gap'::interval
WHERE email = :'buyer';
```

```bash
run
```

`orders.done` is 1, the order is `PAID` and the letter came.

**9. The address belongs to an account with a password.**

```bash
start demo-athlete@thedisciplineprogram.com
```

The answer is `SIGN_IN` with a `signInUrl`, and Monobank knows nothing of it yet. Open the address in a
window where nobody is signed in: the login comes first, and right after it the page of the local Monobank.
Opened once more, the address leads to the same page. Press "Pay": the purchase is his, and the letter has no link
for a password. Now the address leads to `http://localhost:4710/storefront?…&purchase=ALREADY_YOURS…`.

**10. The other outcomes.** A choice holds for the next press of "Pay", and a press without a choice is
paid.

| Before "Pay"                  | What the local Monobank does               | What `status` answers                                                                     |
| ----------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `next_page PAID`              | takes the money and sends the message      | `RECEIVED`                                                                                |
| `next_page PAID_MESSAGE_LOST` | takes the money and sends no message       | see step 8                                                                                |
| `next_page HELD`              | holds the money, which is not a payment    | `CHECKING`; the order stays `OPEN`                                                        |
| `next_page WRONG_AMOUNT`      | takes 1.00 more than the invoice asked for | `CHECKING`; the order is `UNCONFIRMED`, `MISMATCH`, and the log has an error for a person |

To give a payment back, name the id of its order; `status` then answers `NOT_PAID`:

```bash
curl -sS -X POST http://127.0.0.1:4714/stub/refund -d '{"reference":"<order id>"}'
```

To let the mailbox refuse the next email with a status from 400 to 599, once:

```bash
curl -sS -X POST http://127.0.0.1:4715/stub/next-email -d '{"status":503}'
```

The letter stays without an outcome, and a run ten minutes later sends it, with the same link.

**11. An order that nobody paid leaves after 30 days.** Repeat the SQL of step 8 with `31 days` and
`declined@example.com`, then call `run`: the order is `CLOSED`. The nightly sweep of the admin deletes it. Start
the admin with the same `CRON_SECRET` in `apps/admin/.env.local`, then:

```bash
curl -sS -H 'Authorization: Bearer local-cron-secret' http://localhost:4712/api/cron/retention
```

`purchaseOrderDeleted` is 1. Paid, returned and unclear orders stay.

**12. The reminder to set a password.** Begin with the SQL of step 13: the block that lets time pass moves
the periods of all buyers, so those of the steps above would be reminded and charged as well. Start and pay
for `newcomer@example.com` as in step 3, and do not open the link of its letter. Then let `26 days` pass
with the block of step 6 of the section above, so that the end of the paid period is two days ahead, and
call `run`: `reminders` is 1, and the mailbox holds "Set your password by <date>: Local renewal" with the
button "Set your password". The link of the first letter opens "This link no longer works". Call `run` once
more: `reminders` is 0 and no letter comes. Press the button and set a password: you are signed in, and the
program is there. Let `3 days` more pass and call `run`: `charges.paid` is 1, and the letter is "Renewed:
Local renewal". Without the password that run charges nothing and sends "Not renewed: Local renewal".

**13. Clean up.** This deletes every purchase of the local database, those of the section above too, and the
accounts that orders opened. The product, the plan and the demo athlete stay:

```sql
BEGIN;
CREATE TEMP TABLE opened ON COMMIT DROP AS
SELECT p."userId" AS id
FROM app_purchase_orders o
JOIN app_purchases p ON p.id = o."purchaseId"
WHERE o."isAccountOpened";
DELETE FROM app_billing_webhook_events;
DELETE FROM app_purchase_orders;
DELETE FROM app_transactions;
DELETE FROM lms_plan_enrollments WHERE "subscriptionId" IS NOT NULL;
DELETE FROM app_purchases;
DELETE FROM app_subscriptions;
DELETE FROM users WHERE id IN (SELECT id FROM opened);
COMMIT;
```

Then stop the two local servers, as at the end of the section above, and restart them before the next check:
their invoices and emails would outlive the rows.

## Troubleshooting

- **`docker compose up` fails to bind 5460** — something else owns the port; use `task stack:up TDP_DB_PORT=<port>`.
- **A dev port is taken** — the apps listen on 4710 (marketing), 4711 (platform), 4712 (admin) and
  4713 (storybook), moved off 3000-3002 and 6006 on 2026-11-03 because other projects on this box
  bind those. The block avoids the common dev-tool defaults, sits below this box's Linux ephemeral
  range (`/proc/sys/net/ipv4/ip_local_port_range`, 44620-48715) and the Windows dynamic range
  (49152 and up), and outside the ranges Windows reserves (`netsh.exe int ipv4 show excludedportrange
protocol=tcp`; 5357 and 50000-50059 today) — WSL's mirrored networking shares the port space with
  Windows. For one session on another port: `pnpm --filter <app> exec next dev --port <port>`, with
  that app's `NEXTAUTH_URL` / `NEXT_PUBLIC_APP_URL` and the other apps' URL of it moved to match.
- **Image pull fails with `docker-credential-desktop.exe not found`** — Docker Desktop's credential
  helper is missing from a non-interactive PATH; pull once from an interactive terminal. The image
  is already cached on the owner's box.
- **`postgres:alpine` without a tag** — never; PG18 moved the data directory and the volume mount
  breaks (mobile-publish P0 hit this). Stay on `postgres:17-alpine`.
- **`task stack:reset` took my hand-made plans** — it drops the volume by design; `stack:down` is
  the one that keeps data.
- **A dev server still talks to Neon after the env change** — Next reads `.env.local` at boot;
  restart it.
- **`refusing to run the api-server tests: DATABASE_URL …`** — the suite accepts a test database
  only; run `task test:api` or `task test`, or export a `DATABASE_URL` that names a loopback host,
  one path segment and a database called `test` or ending in `_test`.
