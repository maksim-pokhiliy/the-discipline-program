# storefront-billing — domain model (target)

The model the owner ratified on 2026-09-23 («модель заходит»), written as the source the P0.3 corpus and every later executor prompt quote. Step-level details are marked _(step)_ and are decided in the step that ships them — not here.

## 1. Entities (Prisma sketch, names indicative)

```prisma
enum BillingProvider { MONOBANK  MANUAL  FREE }      // FREE = zero-price products (the D-13 trial); APPLE reserved (ADR-0044)
enum PlanDelivery    { JOIN  COPY }                   // D-4
enum PeriodUnit      { DAY  WEEK  MONTH  YEAR }       // maps 1:1 to mono `interval` `{n}{d|w|m|y}`
enum SubscriptionStatus { ACTIVE  PAST_DUE  CANCELED  EXPIRED }   // TRIAL removed — a trial is a zero-price FREE product, not a status (D-13)
enum TransactionKind { INITIAL  RENEWAL  ONE_OFF  REFUND }

model Product     { …existing CMS facet… ; plans ProductPlan[] ; prices Price[] }   // stripeProductId leaves in 0.3b (D-18)
model ProductPlan { id ; productId ; planId ; delivery PlanDelivery ; @@unique([productId, planId]) }
model Price       { id ; productId ; amountCents Int ; currency Currency @default(UAH) ;
                    periodCount Int ; periodUnit PeriodUnit ; autoRenew Boolean ; isActive Boolean }   // periodCount 1..365 (CHECK); autoRenew = the auto-renew form is offered (D-15); stripePriceId + PriceInterval leave in 0.3b
model Subscription {
  id                     String @id @default(cuid())          // was an external Stripe id (ADR-0014) — now ours
  userId ; productId ; priceId?                                // nullable: a MANUAL grant has no price; CHECK keeps it mandatory for every other provider (D-17)
  provider               BillingProvider
  providerSubscriptionId String? @unique                       // mono subscriptionId on the native path (D-3)
  cardToken              String?                               // mono card token on the MIT path (D-3); plain text; the wallet id is the platform userId, no column (D-17)
  status                 SubscriptionStatus
  autoRenew              Boolean                               // the form the buyer chose (D-15)
  currentPeriodStart ; currentPeriodEnd
  graceEndsAt DateTime? ; canceledAt DateTime? ; endedAt DateTime?
  @@unique([userId, productId])                                // D-2 — replaces userId @unique (ADR-0008)
}
model PlanEnrollment { …existing… ; subscriptionId String? ; subscription Subscription? @relation(onDelete: SetNull) }
model Transaction  { …existing… ; provider BillingProvider ; kind TransactionKind ; periodStart? ; periodEnd? ; @@unique([provider, providerTxId, kind]) }   // providerTxId = mono invoiceId; a refund lives on the original invoice id (D-17)
model BillingWebhookEvent { id ; provider ; eventKey String ; payload Json ; receivedAt ; processedAt? ; error? ; @@unique([provider, eventKey]) }   // idempotency ledger for inbound webhooks (RequestIdempotency is for client keys)
```

Decided in step 0.3 (`step-0.3-prompt.md`, D-15..D-18): the exact indexes; the mutation-invariant trace (no unique here sits on an ordered column; the purchase path upserts and retries on P2002 / P2034); `PlanEnrollment.subscriptionId` is an index, never a unique — a product with two plans feeds two enrollments from one subscription.

## 2. Subscription FSM

```
(purchase paid)      ──► ACTIVE ──(renewal paid)──► ACTIVE (period rolls)
ACTIVE ──(renewal declined)──► PAST_DUE ──(paid within grace)──► ACTIVE
PAST_DUE ──(graceEndsAt passed)──► EXPIRED
ACTIVE ──(athlete cancels)──► CANCELED   (canceledAt set; provider canceled at once; access to currentPeriodEnd)
PAST_DUE ──(athlete cancels)──► CANCELED (currentPeriodEnd is already past, so access ends at once)
CANCELED ──(currentPeriodEnd passed)──► EXPIRED
ACTIVE(one-off, autoRenew=false) ──(currentPeriodEnd passed)──► EXPIRED
CANCELED | EXPIRED ──(new purchase of the same product)──► ACTIVE (same row, new period)   // one row per (user, product)
MANUAL: created ACTIVE with currentPeriodEnd = the grant's end; expires like a one-off.
```

Access window = `currentPeriodEnd` (+ grace while PAST_DUE). Grace = 2 days (D-11 Q4, Denys 2026-09-24), 48 hours from the declined charge. Every pair of state and event without an arrow is refused; the four kinds of refusal and the dates each transition sets are D-25.

## 3. Access resolution (D-7) — the only cross-context door

`authz/resolveEnrollmentAccess(enrollment) → OPEN | CLOSED`:

- An enrollment that is not `ACTIVE`, or is removed, never reaches the gate: the plan is absent from the timetable and a session answers 404, as before.
- `subscriptionId = null` → OPEN (coach-granted; pre-cutover rows and explicit coach grants).
- subscription `ACTIVE` and auto-renewing → OPEN · `ACTIVE` without auto-renewal and `now < currentPeriodEnd` → OPEN · `PAST_DUE` and `now < graceEndsAt` → OPEN · `CANCELED` and `now < currentPeriodEnd` → OPEN · otherwise CLOSED. A lapse never edits the enrollment (D-7, amended 2026-12-22).

Callers: `plan-timetable` (per enrollment: CLOSED enrollments render as a wall entry, not omitted), `session-detail` / `session-access` (CLOSED → the wall reason, not 404), the iOS shim `GET /program` (link → plan → this identity's enrollment → OPEN: the real day · CLOSED: the text day (D-8) · no enrollment on the linked plan: OPEN until the 4.1 grant, SB-11). The coach's and the admin's own surfaces never call the gate; it asks for no role, so a coach who rides a plan is an athlete there.

## 4. Purchase flows

**Auto-renew (autoRenew = true).** Checkout → invoice (or `subscription/create`, per D-3) with the fiscal basket → mono page → `success` webhook → `Transaction(INITIAL)` → `Subscription ACTIVE` (period = price period from the payment date) → side effects (§5) → emails. Each period: renewal charge per D-3 → `RENEWAL` transaction → period rolls; declined → `PAST_DUE` + email + grace.

**One-off period (autoRenew = false).** Same first leg, no card stored; `Subscription ACTIVE` with `currentPeriodEnd = paid + period`; reminder email 3 days before the end with a renew link; at the end → `EXPIRED` → wall with the same renew link.

**FREE (zero price, D-13).** Checkout on a zero-price product skips the provider: `Subscription(FREE, ACTIVE, autoRenew = false, currentPeriodEnd = now + period)` is created at once, side effects (§5) run, the athlete lands on the timetable; expiry closes access like a one-off. No card, no invoice, no email beyond the invite for a newcomer.

**MANUAL.** Head coach / admin action "grant access until <date>" → `Subscription(MANUAL, ACTIVE, currentPeriodEnd = date)` + enrollment if missing. No charge, no email unless asked.

**Cancel.** Athlete action → provider cancel (`subscription/edit cancel` or dropping the token, per D-3) → `CANCELED`, access to `currentPeriodEnd`, confirmation email. No refund from the platform (D-11 Q5).

## 5. Purchase side effects (D-4) — one transaction

For each `ProductPlan` of the product:

- **JOIN**: upsert `PlanEnrollment(planId, athleteId)` → `ACTIVE`, `boardedAt = today` on first creation (an existing `PAUSED` row → `ACTIVE`, `boardedAt` unchanged), `subscriptionId` set.
- **COPY**: create a new `TrainingPlan` (creator = the source plan's creator, name = source + athlete, status `ACTIVE`), clone every week of the source re-anchored to the boarding Monday + k·7 days (existing `deepCloneSessionsInto` per day), then enroll as JOIN. _(step 1.2: what a second purchase of the same COPY product does — a fresh copy vs re-activating the previous one; lean: re-activate if the previous copy still exists and the athlete is its only rider.)_
- Ensure `CoachAthleteAssignment(coach = plan creator, athlete)` exists.
- Newcomer: `createPendingUser(ATHLETE)` once the payment is confirmed, never before it (D-33) + `issueInviteAndSendEmail` — the existing invite flow; the actor for system-issued invites is a fixed system admin id _(step 1.2)_.

## 6. Provider seam

`PaymentPort` as shipped in 0.5 (`packages/api-server/src/infrastructure/payment/port.ts`, PR #407), plain records in and out, our vocabulary, no Prisma row: `createPurchase({ amountCents, currency, reference, description, basketLine, redirectUrl, webhookUrl, validitySeconds?, storeCard: { walletId } | null }) → { providerRef, redirectUrl }` · `chargeStoredCard({ cardToken, amountCents, currency, reference, description, basketLine, webhookUrl }) → { providerRef, status, amountCents, currency, challengeUrl, modifiedAt }` (a decline or a `processing` + challenge is an outcome, never an exception) · `fetchPurchase(providerRef) → PurchaseState` · `forgetStoredCard(cardToken)` (cancel at period end drops the token; unverified by execution until SB-38) · `verifyWebhook({ rawBody, signature }) → Promise<boolean>` over the raw bytes with the signing key fetched, cached and refetched at most once per minute · `parseWebhook(rawBody) → PurchaseState` (the webhook body is the invoice status body). `PurchaseStatus` is ours: `AWAITING_PAYMENT · PROCESSING · HELD · SUCCEEDED · FAILED · REFUNDED · EXPIRED`, one to one with Monobank's seven. The `monobank-*` files are private to the directory (rule `api-server-payment-vendor-is-private`); consumers take `defaultPayment` by factory DI through `endpoints/billing/`; env from `packages/env/src/monobank.ts` (`MONOBANK_API_URL`, `MONOBANK_MERCHANT_TOKEN`, optional pinned `MONOBANK_WEBHOOK_PUBLIC_KEY`) and `packages/env/src/billing.ts` (`BILLING_ENCRYPTION_KEY`, the card-token cipher of D-20 bound to the `userId`). Writes go out once, never retried; the seam README carries the rules 1.2 and 1.3 build on (SB-45, SB-48).

## 7. Cron (platform app, `CRON_SECRET` pattern from admin retention)

Hourly (D-29; built in 1.3a except the emails and the reminders): expire `PAST_DUE` past grace → `EXPIRED` + email · expire one-off / MANUAL past `currentPeriodEnd` · send one-off reminders (T-3 days) · reconcile: for every `ACTIVE` provider subscription, confirm with mono (`invoice/status` / `subscription/status`) and repair a missed webhook · (MIT path) issue due renewals. Every action idempotent; every skip logged with a reason.

## 8. Surfaces (what each role sees)

- **Athlete (web):** profile "Subscription" card per product: status, next charge / period end, amount, cancel, renew, one-off renew; the wall replaces the timetable entry / session when CLOSED, with the reason and the renew button, which leads to the program's dialog on the site (D-33).
- **Athlete (iOS):** the real day, or the text day (D-8). Never a link.
- **Coach:** roster chip paid / grace / closed per athlete and plan, filter, drawer detail; head coach: "grant access until <date>" (MANUAL). Data via a billing-owned endpoint (SB-7).
- **Admin:** product form: plan bindings with delivery, prices (UAH, period, auto-renew); user page: subscriptions, transactions, grant / extend / revoke; subscriptions list with status filters.
- **Public:** storefront (`en` + `uk`) → the program's dialog on the site (existing email → the platform's sign-in, then straight on) → mono page → the page after the payment, on the site (D-33).

## 9. Rollout (D-9, plan 4.1–4.3)

Grant script (dry-run → apply, idempotent): for every existing athlete, on every plan they ride — a `MANUAL` subscription until X and the enrollment link; imported iOS athletes without any enrollment get one on the plan behind their level's GENERAL link (SB-11). Announcement by Denys with X. At X the grants expire; the gate closes non-payers; the coach sees them as "closed"; nobody edits anything by hand.

## 10. Constraints the executor must honor

Sacred list in `charter.md` · dep-cruiser boundaries · no `Idempotency-Key`-less mutations (ADR-0036) · money is integer · every webhook 200-fast + ledger-first · no Stripe shapes survive W0 (SB-8) · Apple 3.1.1: no CTA in the iOS DTO.
