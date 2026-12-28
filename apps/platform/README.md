# platform

Coach + athlete experience for The Discipline Program. Mobile-first PWA serving the coach console and athlete-facing surface. Independent NextAuth instance, separate from admin.

## Where it runs

- **Port:** `3001`
- **Dev:** `pnpm --filter platform dev`
- **Build:** `pnpm --filter platform build`
- **Bundle analyze:** `pnpm analyze:platform` (root)

## Environment

`apps/platform/.env.local`. Validators imported at module entry: `@repo/env/base`, `@repo/env/auth`, `@repo/env/sentry`, `@repo/env/mobile-publish`, `@repo/env/mobile-shim`. See the root [README — Environment Variables](../../README.md#environment-variables) and [`docs/DEPLOY.md`](../../docs/DEPLOY.md).

Required in this app:

- `DATABASE_URL` — Postgres connection string.
- `NEXTAUTH_SECRET`, `NEXTAUTH_URL` — platform runs its own NextAuth instance ([ADR 0011](../../docs/adr/0011-two-independent-nextauth-instances.md)).
- `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_MARKETING_URL` — HTTP loopback + cross-app links.
- `BLOB_READ_WRITE_TOKEN` — Vercel Blob token for coach avatar uploads ([ADR 0013](../../docs/adr/0013-vercel-blob-for-image-storage.md)).
- `MOBILE_PUBLISH_ENCRYPTION_KEY`, `LEGACY_MOBILE_API_BASE_URL` — legacy mobile connector, no longer on the publish path: the iOS app is served by this platform since the 2026-09-17 apex cutover (`/api/v1/*`) and publish writes its own snapshot since 2026-10-03. Retiring at P4.1b (ADR-0043); until then the vars stay REQUIRED — `/api/v1/program` module-initialises them. Validated at boot via `next.config.ts`, consumed server-side in `@repo/api-server`.

Storefront billing, all optional: `MONOBANK_MERCHANT_TOKEN`, `MONOBANK_API_URL`, `MONOBANK_WEBHOOK_PUBLIC_KEY`, `BILLING_ENCRYPTION_KEY` (the card-token cipher). A purchase with a price above 0 and the webhook (`/api/billing/monobank/webhook`) need the token and the key: without either they answer 503 `PAYMENTS_UNAVAILABLE`, the hourly run (`/api/cron/billing`) charges nobody, and everything else works, a free product included. The run also needs `CRON_SECRET`, which Vercel sends with each call: without it every call answers 401. The purchase, webhook and run routes set `maxDuration` 300.

Optional: `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` (rate limiting on writes), Sentry tokens.

## Layout

```
src/
  app/
    (auth)/             Auth route group (login, accept-invite)
    athlete/            Athlete-facing routes (today's session, profile)
    coach/              Coach-facing routes (athletes, plans, profile)
    api/                Route handlers covering coaching, billing, IAM, storage, ops surfaces
  modules/              Feature modules — one per top-level concern
  lib/                  App-local helpers (auth wrappers, query client, role guards)
  proxy.ts              Next.js middleware (auth gate + role split + CSP nonce)
```

Modules:

- `auth`, `invite` — login + invite-accept flows
- `dashboard` — athlete today / coach overview entry
- `athletes`, `plans` — coach console (browse athletes, list plans)
- `plan-detail` — per-plan calendar viewport (week-by-week navigation, week notes)

The athlete vs coach surface split is enforced at the route level (`app/athlete/*` vs `app/coach/*`) and at the proxy level (role-based redirect). Platform consumes the coaching, billing, IAM, and storage contexts — see [`docs/BOUNDED-CONTEXTS.md`](../../docs/BOUNDED-CONTEXTS.md).

## Conventions

- Mobile-first: `Stack spacing={4}` is the spacing primitive (memory: pattern compliance). Reuse `ChipTab` / admin filter primitives — do not reinvent.
- Mutation `onError` MUST chain through `notifyError` (and/or `getIssues`) from `@repo/query` (`packages/query/src/hooks/notify-error.ts`) before falling back to `error.message`.
- Athlete-facing reads are cache-sensitive — see ADR 0010 for the BFF caching rationale and the `cache: 'no-store'` discipline.

## Related ADRs

- [ADR 0010 — BFF via HTTP loopback for RSC](../../docs/adr/0010-bff-via-http-loopback-for-rsc.md)
- [ADR 0011 — two independent NextAuth instances](../../docs/adr/0011-two-independent-nextauth-instances.md)
- [ADR 0017 — Anemic domain model acceptable pre-product](../../docs/adr/0017-anemic-domain-model-acceptable-pre-product.md)

See the root [README](../../README.md) for the full architecture overview.
