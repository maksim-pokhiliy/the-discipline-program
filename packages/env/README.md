# `@repo/env`

Environment-variable validation for the monorepo. Each subpath exports a `@t3-oss/env-nextjs` validator scoped to a concern; apps import only the subpaths they actually use, so unused env vars never reach the validator and never block boot.

## Public API

```ts
import "@repo/env/base"; // DATABASE_URL, NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_MARKETING_URL, NEXT_PUBLIC_PLATFORM_URL, CRON_SECRET
import "@repo/env/auth"; // NEXTAUTH_SECRET, NEXTAUTH_URL
import "@repo/env/blob"; // BLOB_READ_WRITE_TOKEN
import "@repo/env/email"; // Resend / email-provider keys
import "@repo/env/rate-limit"; // UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN
import "@repo/env/sentry"; // NEXT_PUBLIC_SENTRY_DSN, SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT
import "@repo/env/mobile-publish"; // MOBILE_PUBLISH_ENCRYPTION_KEY, LEGACY_MOBILE_API_BASE_URL
import "@repo/env/mobile-shim"; // MOBILE_SHIM_JWT_SECRET
import "@repo/env/monobank"; // MONOBANK_API_URL, MONOBANK_MERCHANT_TOKEN, MONOBANK_WEBHOOK_PUBLIC_KEY
import "@repo/env/billing"; // BILLING_ENCRYPTION_KEY
```

Side-effect imports validate at module load. The `base` validator additionally re-exports `baseEnv` for code that needs typed access (`import { baseEnv } from "@repo/env/base"`).

## Layout

```
src/
  base.ts        Core URLs + DATABASE_URL — required everywhere; CRON_SECRET, optional, the bearer token of the scheduled jobs (admin + platform)
  auth.ts        NextAuth secrets — admin + platform
  blob.ts        Vercel Blob token — admin + platform
  email.ts       Email provider — admin (transactional only, currently)
  rate-limit.ts  Upstash Redis — apps that gate writes
  sentry.ts      Sentry DSN + build-time tokens
  mobile-publish.ts  Legacy mobile connector — encryption key + legacy API base URL (admin + platform)
  mobile-shim.ts     Mobile compat shim — JWT secret for the iOS bearer token (platform)
  monobank.ts    Monobank acquiring — API URL, merchant token, optional pinned webhook key (platform; all optional, read by the first priced purchase, webhook or billing run; validated when a billing route first loads, never from next.config.ts)
  billing.ts     Card-token cipher key (platform; optional, a priced purchase, the webhook and the charges of the billing run need it; validated like monobank)
```

## Conventions

- Each app imports the validators it needs from its `instrumentation.ts` and `next.config.ts` so failures surface at boot, not at request time. `monobank` and `billing` are an exception: no `instrumentation.ts` or `next.config.ts` imports them, so they are validated only when the api-server code that reads them (`infrastructure/payment/default-payment.ts`, `endpoints/billing/card-token-cipher.ts`) is first imported. An absent `MONOBANK_MERCHANT_TOKEN` or `BILLING_ENCRYPTION_KEY` passes validation: a purchase with a price above 0 and the Monobank webhook answer 503 `PAYMENTS_UNAVAILABLE`, the hourly billing run ends what is due and charges nobody, and everything else works, a free product included. A malformed one, or a malformed `MONOBANK_API_URL`, fails the import of every billing route. The token is trimmed and must then be printable ASCII without spaces; the key is the base64 of 32 bytes, 44 characters.
- `CRON_SECRET` is optional in `base`. Without it the app boots, and every call of a scheduled job answers 401.
- `SKIP_ENV_VALIDATION=1` bypasses validation for CI builds and local one-off scripts. Production must boot with full validation.
- Real keys never live in `.env.example` — placeholders only.

## Related ADRs

- [ADR 0018 — security deferred decisions](../../docs/adr/0018-security-deferred-decisions.md) (env-handling rationale)
