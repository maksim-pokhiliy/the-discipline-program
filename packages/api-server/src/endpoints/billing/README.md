# Billing endpoints

This directory is the Billing context's place in the endpoint layout of `docs/BOUNDED-CONTEXTS.md` (section 5). The model is ADR-0044's: Monobank behind a provider-agnostic core, one subscription per user and product, and products bound to training plans. The W0 schema is in place (migrations `20260928120000_storefront_billing_w0` and `20261008120000_storefront_billing_w0_contract`), the purchase record came with `20261227225222_storefront_billing_purchases`, and the payment port with its Monobank adapter is in `src/infrastructure/payment/`. An athlete can start a purchase, read his subscriptions and cancel one. **Nothing applies a payment yet**: the webhook route is step 1.2's.

## The endpoints

`index.ts` is the barrel, exported as `@repo/api-server/billing`. The routes are in `apps/platform/src/app/api/platform/athlete/`; no screen calls them yet.

| Route                                        | Calls                           | Answers                                                                                       |
| -------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| `POST purchases`                             | `billingPurchaseApi.start`      | 201: `pageUrl` (Monobank's page), `expiresAt` and `alreadyPaid`                               |
| `GET subscriptions`                          | `billingSubscriptionApi.list`   | the athlete's subscriptions, newest first, each with `isAccessOpen`, `canCancel` and `canPay` |
| `POST subscriptions/[subscriptionId]/cancel` | `billingSubscriptionApi.cancel` | the subscription as it stands after the cancel                                                |

The barrel loads without the billing and Monobank variables: it hands the purchase the function `getDefaultPayment`, not a port, and it does not import the card-token cipher. Without a merchant token a purchase answers 503 `PAYMENTS_UNAVAILABLE` before it reads or writes anything; the list and the cancel never ask for the port.

**Starting a purchase.** The request names a price and a form (`autoRenew`), nothing else; the amount, the currency and the period come from the database. `purchase-claim.ts` decides in one short transaction under an advisory lock of the athlete (`billing-purchase:<userId>`), with the pure rules of `purchase-rules.ts`: what the purchase is to his own subscription (`NEW`, `EXTENSION` or `PAY_NOW`), whether the product is for sale, and which of its plans he already pays for in another product. Only a `MONOBANK` subscription that is still open counts there (D-27): when it covers every plan the purchase is refused, when it covers some they come back in `alreadyPaid`, for the client to show before it sends the buyer to the page. The transaction writes a `Purchase` as `CLAIMED`, and only then, outside the lock, is Monobank called.

| Stage         | Meaning                                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------- |
| `CLAIMED`     | written before the call; holds its place for 30 s, after which the next start marks it `UNCONFIRMED`                |
| `OPEN`        | Monobank answered; the invoice id (`providerRef`) and the page address are stored                                   |
| `UNCONFIRMED` | the outcome of `invoice/create` is unknown, or the claim ran out of time; no address left the server, blocks nobody |
| `CLOSED`      | the invoice is known to be dead                                                                                     |
| `PAID`        | Monobank says it is paid, and nothing has applied it yet                                                            |

An athlete holds at most one payable page per training plan. His `CLAIMED`, `OPEN` and `PAID` purchases of the same product, or of one that shares a plan with it, stand in the way of a new one. `purchase-invoice.ts` settles an `OPEN` one by Monobank's status: the same request gets the same page back while it can be paid and more than a minute of its hour is left, and a new invoice is opened only once the old one is known to be dead (a payable or a declined one is removed first, and its status read again). A declined one is dead only when it was declined before the removal too and the removal was answered, or once its hour and 30 s are over; one that awaited payment and reads declined after the removal was being paid meanwhile, so the start answers 502. The next press settles it if Monobank answers the second removal, otherwise a press after the hour and 30 s. An `OPEN` purchase whose invoice Monobank does not read stays in the way, because it may have been paid; nothing ends such a record yet (step 1.2 below). An invoice lives one hour. Its return address (`/athlete/profile`) and its webhook address (`BILLING_WEBHOOK_PATH`, exported by the barrel: `/api/billing/monobank/webhook`, a route that does not exist yet) are built from `NEXT_PUBLIC_PLATFORM_URL`, never from a request header.

| Refusal                    | When                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| 409 `ALREADY_SUBSCRIBED`   | his subscription to this product is `ACTIVE` and renews itself; `details.subscriptionId`               |
| 409 `NOT_FOR_SALE`         | the product, its plans, the price or the form cannot be sold; `details.reason` is one of `SaleRefusal` |
| 409 `ALREADY_COVERED`      | every plan of the product is already paid for; `details.coveredBy`                                     |
| 409 `PURCHASE_IN_PROGRESS` | another request is at Monobank right now, or died there less than 30 s ago; ask again                  |
| 409 `PAYMENT_PROCESSING`   | an earlier invoice in the way is paid or being paid                                                    |
| 503 `PAYMENTS_UNAVAILABLE` | the server has no merchant token                                                                       |

A failing Monobank answers with the errors of the payment README, and an earlier invoice it did not close with a 502.

**The list and the cancel.** `subscription-now.ts` applies a due end event in memory, so a lapsed row reads `EXPIRED` before anything has written it. `currentPrice` is what the next payment would cost, not what the athlete paid. A cancel takes an auto-renewing `ACTIVE` row or a `PAST_DUE` one; it answers 409 for an open row that does not renew and the current state for a repeat. The write is conditional on the state that was read, up to three attempts, and clears `cardToken`. Monobank is not called, because one card may stand behind several subscriptions of the athlete.

## What else is here

`billing-schema.invariants.test.ts` proves the W0 constraints against a real database, each with the refused case and a legal neighbour for every column of a composite key: `(userId, productId)` and `providerSubscriptionId` on subscriptions, the three CHECKs (a price for every provider except `MANUAL`, a period of 1 to 365 units, an amount of 0 to 99 999 999 cents), `(provider, providerTxId, kind)` on transactions, `(provider, eventKey)` on webhook events, `(productId, planId)` on plan bindings and their cascade when a plan is hard-deleted, an enrollment keeping its row when its subscription is deleted, the `Restrict` from a subscription to its product and to its price, and the `Restrict` from a subscription and from a transaction to their user; it also proves that the Stripe-era columns and the `PriceInterval` type are gone. The cascades and restricts fire on hard deletes only: the application soft-deletes plans, users and products, so their deletes never reach these foreign keys. The fixtures live in `src/test/billing-helpers.ts`, and their cleanup deletes the ledger rows and the purchases of a buyer before the buyer. `purchase-record.invariants.test.ts` does the same for `Purchase`: its unique `providerRef` and its three `Restrict` foreign keys.

`card-token-cipher.ts` is the card-token cipher of D-20: an instance of `createTokenCipher` (`src/utils/token-cipher.ts`, AES-256-GCM with a random 12-byte IV and a 16-byte tag) keyed by `BILLING_ENCRYPTION_KEY`, a key of its own and never `MOBILE_PUBLISH_ENCRYPTION_KEY`. It exports `encryptCardToken(cardToken, userId)` and `decryptCardToken(payload, userId)`: the token is bound to the platform `userId` as associated data, so a ciphertext copied to another user's row does not decrypt. Decryption throws on a tampered payload, on one sealed under another key and on one sealed for another user. The cipher is built when the module is imported, so a key that does not decode to 32 bytes fails the import instead of the first charge (fail-closed, as the mobile-publish cipher does). Its key-identity test proves the instance uses its own key: a token it seals opens under the billing test key and not under the mobile-publish one. Nothing but tests imports the module yet, so no route reads `BILLING_ENCRYPTION_KEY`.

`subscription-state-machine.ts` is the life of a subscription as a pure function: `applySubscriptionEvent(state, event)` returns the next state with its dates, or a refusal. The states are the four of `SubscriptionStatus` and `null` for "no row yet"; the events are a paid purchase, a paid renewal, a declined renewal, the end of the grace, a cancel and the end of a period. It reads no clock, no database and no environment. The grace is `SUBSCRIPTION_GRACE_DAYS`, 48 hours from the declined charge. `graceEndsAt` is set only while `PAST_DUE`, and `endedAt` only while `EXPIRED`. The list, the purchase and the cancel apply its end events, and the cancel its cancel event; the payment and decline events have no caller before 1.2 and 1.3.

A refusal has one of four reasons. `STALE` is a repeat or an event of a period already behind, and says only that the row does not move. On a payment event, a paid purchase or a paid renewal, the caller settles it by its own ledger: a transaction already recorded and applied needs nothing, and a payment the ledger does not know as applied is treated as `UNAPPLIED_PAYMENT`, recorded and settled, never dropped. On the other events `STALE` needs nothing. `NOT_DUE` means the boundary has not come. `NO_TRANSITION` means the pair has no arrow. `UNAPPLIED_PAYMENT` means money arrived and moved nothing: a caller never drops it.

The machine recognises a repeated payment by its period: one that starts before the row's `currentPeriodEnd` is `STALE`, for a purchase and a renewal alike. A paid purchase that starts exactly at that end extends a row that is `CANCELED`, or `ACTIVE` without renewal: `currentPeriodStart` stays and the end moves. On a `PAST_DUE` row with a grace it settles the owed period. On an auto-renewing `ACTIVE` row it is `UNAPPLIED_PAYMENT`. The machine checks the dates of an event itself: an invalid date, or a paid period that does not start before it ends, throws `InternalServerError`.

It cannot check the rest, so its callers owe it six things:

- A period's start comes from the row as it stood at the payment's instant, never from the moment a webhook was read. If access was open then, in the grace too, the period starts at the row's `currentPeriodEnd`: started at the payment, every early extension would be `STALE`. If access was already closed, the due end event goes first and the period starts at the payment, as it does where there is no row.
- The dates of an extension are fixed once, with the transaction that records the payment, and a repeat carries the same dates. Recomputed from the moved row they would extend it again, and the machine could not see it.
- A renewal period starts no earlier than `currentPeriodEnd`.
- The write is conditional on the state that was read.
- Before a purchase or a cancel on a row that the access gate already closes and that is not `EXPIRED` yet, the caller first applies `period-ended` or `grace-ended`, then the event (`settleSubscription` picks the event). Without the end event, a purchase that starts after the end of a lapsed `ACTIVE` or `PAST_DUE` row is refused as `UNAPPLIED_PAYMENT`, and an athlete who has paid stays closed. Before a cancel, the end event keeps `endedAt` at the instant access closed, and the cancel that follows answers `NO_TRANSITION`, because nothing is left to cancel.
- A `MANUAL` or `FREE` row is created with `autoRenew: false`, or it never ends by itself.

A cancel carries no period, so only the endpoint's `Idempotency-Key` protects it from a late replay.

The admin product form still writes the product price through `endpoints/cms/product/admin.ts` until the billing admin of step 3.1.

## The shapes

- `ProductPlan` binds a product to a training plan with a `delivery`: `JOIN` enrolls the buyer into that plan, `COPY` clones the plan for the buyer and enrolls them into the copy.
- `Price` is `amountCents` + `currency` + `periodCount` / `periodUnit` + `autoRenew`, where `autoRenew` means the auto-renewing form is offered besides the one-off paid period.
- `Subscription` is one row per `(userId, productId)`. `provider` is `MONOBANK`, `MANUAL` or `FREE`; `status` is `ACTIVE`, `PAST_DUE`, `CANCELED` or `EXPIRED` and changes in place; `autoRenew` is the form the buyer chose; `priceId` is null only for a `MANUAL` grant. The `id` is our own cuid, and the provider's id, when there is one, is `providerSubscriptionId`.
- `Purchase` is one started purchase: the terms as they were sold (price, form, amount, currency, period), its `kind` (what it was when it was started, not what its payment will be applied as), its `stage`, `providerRef` (Monobank's invoice id, unique), `pageUrl` and `expiresAt`. Its `id` is the reference Monobank echoes. The terms are stored because a price row is edited in place.
- `Transaction` is unique on `idempotencyKey` and on `(provider, providerTxId, kind)`. The kind is part of the key because a refund shares the invoice id of the payment it reverses.
- `BillingWebhookEvent` is the inbound ledger, unique on `(provider, eventKey)`.
- `PlanEnrollment.subscriptionId` points at the subscription behind an enrollment; null means coach-granted access.

The three Stripe-era columns and the `PriceInterval` enum left the database with the contract half of W0 (migration `20261008120000_storefront_billing_w0_contract`); nothing in the schema refers to Stripe any more.

## What lands here, step by step

Step numbers follow `initiatives/storefront-billing/plan.md`. Route handlers stay in the apps; this folder holds the logic they call.

- **0.5, payment port, adapter and card-token cipher: done.** Of that step, only the cipher is in this folder. `src/infrastructure/payment/` holds `PaymentPort` and its one Monobank adapter (`createMonobankAdapter`, and `getDefaultPayment`, which builds it from `@repo/env/monobank` on first use); the billing contracts are in `packages/contracts/src/entities/billing/` and their mappers in `src/mappers/billing/`. Endpoints here receive the port through a factory, the DI seam `endpoints/storage/` uses, except that the factory takes a function that returns the port. Their tests pass a fake port to the factory and import the port type the way `src/infrastructure/payment/README.md` ("Files and wiring") says.
- **1.1a, the subscription state machine: done.** The access gate of the same step is in `src/authz/`.
- **1.1b, the first endpoints: done.** Start a purchase, cancel, my subscriptions ("The endpoints" above).
- **1.2, the webhook path.** Record the event in `BillingWebhookEvent` first (a duplicate key means it was already received), write the `Transaction`, drive the state machine, then run the purchase side effects: `JOIN` enrolls, `COPY` clones and enrolls, a newcomer gets a pending account and an invite. A zero-price `FREE` purchase skips the provider. The D-20 rules apply here: the ledger stores a body only after `verifyWebhook` accepted its raw bytes, and stores it with `walletData.cardToken` replaced by a fixed marker, while the token itself reaches `Subscription.cardToken` only through `encryptCardToken`, bound to the subscription's `userId`. Parsing a redacted ledger body yields a `STORED` card whose `cardToken` is the marker, so a replay never takes `cardToken` from a ledger body: it skips the write when the token equals the marker. `BillingWebhookEvent.error` and log lines carry our own message and codes, never the text of a Prisma or Postgres error.

  What the purchase endpoints leave to 1.2:

  - The route stands at `BILLING_WEBHOOK_PATH`.
  - A payment is applied from the `Purchase` record, under the athlete's lock of `purchase-claim.ts` (not exported yet), because a start reads his subscriptions and purchases under it.
  - Monobank sends a `created` webhook at once, so it can arrive while the purchase is `CLAIMED`. It leaves the stage alone: the running start publishes the page, and if the stage was moved from under it, it removes its own invoice.
  - What the payment does is decided by the subscription row at the payment's instant, not by `Purchase.kind`, which may be out of date by then.
  - Whether access was open at that instant is worked out from the dates, not asked of the access gate about the row read later: an `EXPIRED` row was open until `endedAt`, a `CANCELED` one until the later of `canceledAt` and its period's end.
  - The end of a period is computed nowhere yet. The rule for month ends and the time zone needs a decision first.
  - A cancel that came between the payment and its webhook must not be undone silently: applying the purchase makes the row `ACTIVE` again. What happens then needs a decision.
  - A paid purchase over a `MANUAL` or `FREE` row also writes `provider` and `priceId`, which the state machine does not carry; without them the row never counts as cover.
  - The transaction's `kind` comes from the purchase record, never from the row, which moves: `kind` is part of the ledger's unique key, and a repeat that computed another one would slip past that key.
  - A payment for a `CLOSED` or an `UNCONFIRMED` purchase is recorded and settled like any other, never dropped. The webhook of an `UNCONFIRMED` one goes through the check of the payment README ("Outcomes that stay unknown").
  - A `PAID` purchase refuses every new start for its plans with `PAYMENT_PROCESSING`. It needs a marker or a stage that says it was applied, and a way out when it is refunded.
  - The webhook does not end an `OPEN` purchase whose invoice expired, because Monobank sends none for that. A rule of 1.2 or 1.3 closes expired pages while Monobank still reads them; one it no longer reads may have been paid and blocks its plans until then.
  - A `FREE` purchase does not fit this start: the answer requires a `pageUrl`, and a zero amount is refused as `AMOUNT_NOT_POSITIVE`.
  - `BILLING_ENCRYPTION_KEY` joins the configuration check that runs before a purchase, or an auto-renewing buyer could pay with nowhere to keep his card.

- **1.3, renewals, grace and reconciliation.** Charge the stored card when a period ends, move a failed renewal to `PAST_DUE` and an expired grace to `EXPIRED`, and repair a missed webhook from the provider's status.

  What the purchase endpoints leave to 1.3:

  - An athlete in the grace may hold an open "pay now" page. Before the stored card is charged for the owed period, his open purchases of that product are settled, or he can pay twice.
  - Settling alone does not prevent that: a start settles outside the lock and can open a page while the charge is at Monobank. The charge needs a record of its own, written under the athlete's lock, that stands in the way of a start until its outcome is known. None exists today.

  The decline shape of a charge is unverified (SB-1 item 6), so 1.3 decides the mapping after a test-mode observation or the first production decline; until then a 4xx on a charge is an `InternalServerError` and the outcome of the charge is unknown (`src/infrastructure/payment/README.md`).

- **3.1 and 3.2, admin and coach.** Plan bindings, prices, the user billing panel and `MANUAL` grants; the payment state the coach roster reads through a billing-owned endpoint. Binding a plan to a second product while an athlete has both pages open leaves both payable until his next start.

The access gate is not here. `resolveEnrollmentAccess` is in `src/authz/enrollment-access.ts` and is the only reader of subscription state outside Billing; LMS, Coaching and the mobile-compat shim stay Billing-blind (D-7): `.dependency-cruiser.cjs` refuses their imports of Billing's endpoints and mappers, of `src/infrastructure/payment/` and of the `billing` and `monobank` env modules, for the imports it sees (type-only ones escape it, see the payment README). Nothing stops a Prisma read of `PlanEnrollment.subscriptionId` or of the `subscription` relation, so reviews hold that line; the reads that ask the gate (the timetable, and the session check behind the session detail and the two athlete writes) take the fields by spreading `enrollmentAccessSelect`. `apps/platform` may import this folder's `index.ts` and nothing else of Billing, neither its mappers nor `src/infrastructure/payment/` (`platform-no-cms-billing`), and only from the `route.ts` files under `src/app/api/` and their tests, the legacy `v1/` excluded (`platform-billing-only-from-api-routes`). `apps/admin` and `apps/marketing` may import nothing of Billing (`admin-marketing-no-billing`), and none of the three apps the `billing` and `monobank` env modules (`apps-no-billing-env`).

## Rules for the code that lands here

- `Subscription.cardToken` never enters a contract, a mapper or an API response. It is stored encrypted with `encryptCardToken` and decrypted only where the card is charged or forgotten (D-20), and the plaintext must never reach a log line, a stored error or Sentry. The logger redacts the keys `cardToken`, `merchantToken` and `x-token`, and Sentry records no request to Monobank (the payment README, "Transport"). The page address of a purchase is a payable link: it is never logged either.
- The wallet id sent to Monobank is the platform `userId`; there is no wallet column.
- The admin product delete is a soft delete (`src/db/client.ts`), so it never meets the `Restrict` from `Subscription.productId`. Step 3.1 decides what deleting a product with subscriptions means.
- Every mutation takes an `Idempotency-Key` through the route factories (ADR 0036), and money stays integer cents. The key replays an answer and does not serialize parallel requests: a purchase has the athlete's lock for that, a cancel its conditional write.

**Do not put non-Billing endpoints here.** CMS, LMS, Coaching, and IAM each have their own folder.
