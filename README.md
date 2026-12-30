# The Discipline Program

High-performance coaching platform (LMS + Billing) with a Marketing CMS. Turbo monorepo built on Next.js 16, TypeScript (strict), PostgreSQL, and Prisma. Contract-first API design with strict layer isolation.

## Tech Stack

| Category   | Technology                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| Language   | TypeScript 5.7 (strict)                                                                                  |
| Framework  | Next.js 16 (App Router)                                                                                  |
| Database   | PostgreSQL (Neon) + Prisma 6                                                                             |
| UI         | MUI 7, React 19                                                                                          |
| State      | React Query 5, React Hook Form 7                                                                         |
| Validation | Zod                                                                                                      |
| Auth       | NextAuth.js v4.24.x (dual instance, see [ADR 0004](docs/adr/0004-nextauth-with-credentials-provider.md)) |
| Tests      | Vitest                                                                                                   |
| Monorepo   | Turborepo, pnpm                                                                                          |

## Quick Start

### Prerequisites

- **Node.js 24 (LTS)** -- pinned via `.nvmrc` and `engines.node` (floor 24; CI and every Vercel project run 24.x). Recommended: `nvm use` or `volta install node@24`.
- **pnpm 10.33.2** -- pinned via `package.json#packageManager`. Easiest path: enable Corepack (`corepack enable`); falls back to `npm install -g pnpm@10.33.2`.
- **Docker** -- `task stack:up` runs PostgreSQL 17 in a container; every dev server, test run and migration rehearsal targets it. See [docs/runbooks/local-stack.md](docs/runbooks/local-stack.md). A Neon connection string is for read-only looks at a deployed environment, not a dev or test target.

### Setup

```bash
git clone <repo-url> && cd the-discipline-program
pnpm install
```

Copy `.env.example` to the locations below and fill in the values -- see [Environment Variables](#environment-variables) for the complete per-variable reference:

- `apps/admin/.env.local`, `apps/marketing/.env.local`, `apps/platform/.env.local` -- app URLs, auth secrets
- `packages/api-server/.env` -- `DATABASE_URL` + `SHADOW_DATABASE_URL` of the local stack (`task stack:env` prints them)

#### Pulling shared secrets via Vercel CLI (recommended)

Rather than hard-coding Neon DB credentials, NextAuth secrets, and the Resend API key in `.env.local` files, pull them from the project's Vercel environment so your local mirrors what's deployed and rotates with it:

```bash
vercel link                                       # link the local checkout to the Vercel project (one-time)
vercel env pull apps/admin/.env.local             # repeat per-app for admin/marketing/platform
vercel env pull packages/api-server/.env          # api-server (DATABASE_URL for Prisma CLI + tests)
```

Re-run `vercel env pull` whenever a secret is rotated or a new variable is added. Never commit the resulting files (already covered by `.gitignore`).

#### Provisioning `BLOB_READ_WRITE_TOKEN` (admin + platform)

The admin app (CMS/blog/exercise images) and the platform app (coach avatar upload) both need a personal Vercel Blob store for file uploads. Provision one at `Vercel Dashboard → Storage → Create Blob Store`, then copy the read/write token into `apps/admin/.env.local` **and** `apps/platform/.env.local` as `BLOB_READ_WRITE_TOKEN`. Each contributor should use their own store -- don't share tokens.

```bash
task stack:reset    # local Postgres: fresh container, every migration, seed (dev-coach HEAD_COACH + coach profile, dev-admin ADMIN)
task stack:env      # the DATABASE_URL lines for packages/api-server/.env and each apps/*/.env.local
task stack:demo     # optional: demo coach + demo athlete with a published plan (web and iOS sign-in)
pnpm dev            # all four apps in parallel
```

Apps start on ports 4710 (marketing), 4711 (platform), 4712 (admin), 4713 (storybook).

## Project Structure

```
apps/
  admin/          Business panel + Marketing CMS (desktop-first)
  marketing/      Public landing pages
  platform/       Coach + Athlete experience (mobile-first)
  storybook/      Component development

packages/
  api-server/     Business logic + Prisma (sole DB accessor)
  api-routes/     Route handler factories, auth wrappers
  contracts/      Zod schemas + types (the law)
  api-client/     HTTP client for API consumption
  auth/           NextAuth configuration
  errors/         Error hierarchy
  email/          React Email templates (Resend)
  ui/             Shared React components
  query/          React Query hooks factory
  shared/         Navigation, types, constants
  mui/            MUI theme + providers
  env/            Environment variable validation
  eslint-config/  Shared ESLint config
  typescript-config/  Shared tsconfig presets

docs/adr/         Architecture Decision Records
```

## Commands

| Task            | Command                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| Setup           | `pnpm setup` -- install + migrate deploy + seed                                                                   |
| Local stack     | `task stack:up` / `stack:reset` / `stack:env` / `stack:demo` -- [runbook](docs/runbooks/local-stack.md)           |
| API tests       | `task test:api` -- api-server suite against the local `tdp_test` database                                         |
| Dev (all apps)  | `pnpm dev`                                                                                                        |
| Dev (admin)     | `pnpm dev:admin`                                                                                                  |
| Dev (platform)  | `pnpm dev:platform`                                                                                               |
| Dev (marketing) | `pnpm dev:marketing`                                                                                              |
| Dev (storybook) | `pnpm dev:storybook`                                                                                              |
| Build           | `pnpm build`                                                                                                      |
| Type check      | `pnpm check-types`                                                                                                |
| Lint            | `pnpm lint`                                                                                                       |
| Format          | `pnpm format`                                                                                                     |
| Format check    | `pnpm format:check`                                                                                               |
| Unit tests      | `task test` -- the root suite; passes the test database to the api-server files (a bare `pnpm test` refuses them) |
| Clean           | `pnpm clean`                                                                                                      |
| DB generate     | `pnpm db:generate`                                                                                                |
| DB migrate dev  | `pnpm db:migrate`                                                                                                 |
| DB deploy       | `pnpm db:deploy`                                                                                                  |
| DB reset (dev)  | `pnpm db:reset`                                                                                                   |
| DB seed         | `pnpm db:seed`                                                                                                    |

## App Status

| App       | Status                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------- |
| Admin     | Production-ready. CMS + platform management.                                                                         |
| Marketing | Production-ready. Billing flow stubbed.                                                                              |
| Platform  | Active development. Auth, routing, coach console, full athlete experience (timetable / session / records / profile). |

## Documentation

- [CLAUDE.md](CLAUDE.md) -- architecture, code standards, invariants, anti-patterns
- [docs/DEPLOY.md](docs/DEPLOY.md) -- deployment guide
- [docs/DEPENDENCY-GRAPH.md](docs/DEPENDENCY-GRAPH.md) -- package dependency map
- [docs/BOUNDED-CONTEXTS.md](docs/BOUNDED-CONTEXTS.md) -- domain boundaries
- [docs/adr/](docs/adr/) -- Architecture Decision Records

## Data Flow

```
DB Schema -> Contracts (Zod) -> API Server -> API Routes -> Client UI
```

All changes follow this order. Contracts are the single source of truth for API shapes.

## Environment Variables

Validated by `@repo/env` (Zod) when each variable's module loads: most at boot, the billing variables when the code that uses them first loads, never from `next.config.ts`. `SKIP_ENV_VALIDATION=1` bypasses validation (used by CI + local build). See [docs/DEPLOY.md](docs/DEPLOY.md) for per-app usage details.

### Required

| Variable                        | Where                                 | Purpose                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                  | all apps + `packages/api-server/.env` | PostgreSQL connection string (the local stack by default; Neon only on Vercel).                                                                                                                                            |
| `NEXTAUTH_SECRET`               | admin + platform                      | JWT signing secret. Generate: `openssl rand -base64 32`.                                                                                                                                                                   |
| `NEXTAUTH_URL`                  | admin + platform                      | Canonical app URL for NextAuth callbacks.                                                                                                                                                                                  |
| `NEXT_PUBLIC_APP_URL`           | all apps                              | Base URL for HTTP loopback + cross-app links.                                                                                                                                                                              |
| `NEXT_PUBLIC_MARKETING_URL`     | all apps                              | Base URL for the marketing app.                                                                                                                                                                                            |
| `NEXT_PUBLIC_PLATFORM_URL`      | all apps                              | Base URL for the platform app.                                                                                                                                                                                             |
| `BLOB_READ_WRITE_TOKEN`         | admin + platform (file uploads)       | Vercel Blob read/write token.                                                                                                                                                                                              |
| `MOBILE_PUBLISH_ENCRYPTION_KEY` | admin + platform                      | AES-256-GCM key for the legacy mobile connector token-at-rest. Retiring at P4.1 (ADR-0043) — the platform itself serves the iOS app since the 2026-09-17 apex cutover; stays required until the connector edge is removed. |
| `LEGACY_MOBILE_API_BASE_URL`    | admin + platform                      | Base URL of the retired legacy Spring backend. Publishing no longer calls it (since 2026-10-03); the variable stays required until P4.1b removes the connector.                                                            |
| `MOBILE_SHIM_JWT_SECRET`        | platform                              | Signs the bearer token the App-Store iOS app stores for `/api/v1/*`; min 32 chars. Generate: `openssl rand -base64 32`.                                                                                                    |

### Optional

| Variable                      | Purpose                                                                                                                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY`              | Resend API key for every email: invites, password reset, lead notifications and the billing emails. Boot-optional. Without it an invite is refused, a password reset sends nothing and logs an error, a lead notification is skipped, and a billing email stays owed until it lapses. |
| `EMAIL_FROM`                  | Default From address of these emails (must be a verified domain in Resend). Boot-optional; without it the same happens as without the key.                                                                                                                                            |
| `EMAIL_REPLY_TO`              | Reply-To address of these emails. Optional; without it no Reply-To is set, so an answer goes to `EMAIL_FROM`. A malformed one stops every email.                                                                                                                                      |
| `UPSTASH_REDIS_REST_URL`      | Upstash Redis REST URL for rate limiting (no-op when unset).                                                                                                                                                                                                                          |
| `UPSTASH_REDIS_REST_TOKEN`    | Upstash Redis REST token.                                                                                                                                                                                                                                                             |
| `NEXT_PUBLIC_SENTRY_DSN`      | Sentry DSN. Monitoring is no-op when unset.                                                                                                                                                                                                                                           |
| `SENTRY_AUTH_TOKEN`           | Sentry auth token for source-map upload at build time.                                                                                                                                                                                                                                |
| `SENTRY_ORG`                  | Sentry org slug (source-map upload).                                                                                                                                                                                                                                                  |
| `SENTRY_PROJECT`              | Sentry project slug (source-map upload).                                                                                                                                                                                                                                              |
| `MONOBANK_MERCHANT_TOKEN`     | Platform: Monobank acquiring `X-Token`; unset, a priced purchase, a retry of the stored card and the webhook answer 503 and the hourly run charges nobody. Production takes the merchant token; the test-mode one, a personal bank credential, stays in its owner's local file.       |
| `BILLING_ENCRYPTION_KEY`      | Platform: AES-256-GCM key for the stored card token (D-20), never `MOBILE_PUBLISH_ENCRYPTION_KEY`; unset, the same 503 as without the token. Generate: `openssl rand -base64 32`.                                                                                                     |
| `MONOBANK_API_URL`            | Monobank acquiring API base URL; defaults to `https://api.monobank.ua`.                                                                                                                                                                                                               |
| `MONOBANK_WEBHOOK_PUBLIC_KEY` | Pins the webhook signing key (base64, as `GET /api/merchant/pubkey` returns it) for tests and air-gapped runs; leave unset in deployments, where the payment adapter fetches and caches the key.                                                                                      |
| `CRON_SECRET`                 | Admin and platform, a value of its own in each: the bearer token of the scheduled jobs (`/api/cron/retention`, `/api/cron/billing`); unset, every call answers 401. Generate: `openssl rand -base64 32`.                                                                              |
| `SKIP_ENV_VALIDATION`         | Set to `1` to bypass Zod env validation. Used by CI + local builds.                                                                                                                                                                                                                   |
