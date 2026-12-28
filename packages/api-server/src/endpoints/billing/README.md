# Billing endpoints

This directory is the Billing context's place in the endpoint layout of `docs/BOUNDED-CONTEXTS.md` (section 5). The model is ADR-0044's: Monobank behind a provider-agnostic core, one subscription per user and product, and products bound to training plans. The W0 schema is in place (migrations `20260928120000_storefront_billing_w0` and `20261008120000_storefront_billing_w0_contract`), the purchase record came with `20261227225222_storefront_billing_purchases`, the columns that applying a payment needs with `20261228034658_storefront_billing_payments`, and the payment port with its Monobank adapter is in `src/infrastructure/payment/`. An athlete can start a purchase, read his subscriptions and cancel one; the webhook turns a paid invoice into a subscription, a program and a coach, and takes a refunded one back. Nothing charges a stored card yet: renewals are step 1.3's.

## The endpoints

`index.ts` is the barrel, exported as `@repo/api-server/billing`. The athlete's routes are in `apps/platform/src/app/api/platform/athlete/`, and no screen calls them yet; the webhook's is `apps/platform/src/app/api/billing/monobank/webhook/route.ts`, public and signed.

| Route                                        | Calls                           | Answers                                                                                                                                                  |
| -------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST purchases`                             | `billingPurchaseApi.start`      | 201: `pageUrl` (Monobank's page), `expiresAt` and `alreadyPaid`; for a free product `pageUrl` and `expiresAt` are both `null`: nothing to pay, he has it |
| `GET subscriptions`                          | `billingSubscriptionApi.list`   | the athlete's subscriptions, newest first, each with `isAccessOpen`, `canCancel` and `canPay`                                                            |
| `POST subscriptions/[subscriptionId]/cancel` | `billingSubscriptionApi.cancel` | the subscription as it stands after the cancel                                                                                                           |
| `POST /api/billing/monobank/webhook`         | `billingWebhookApi.receive`     | 200 `{ received: true }`, or a refusal ("The webhook" below)                                                                                             |

**Configuration.** The barrel loads without the billing and Monobank variables. A priced purchase and the webhook ask for the port through one function, which first checks `BILLING_ENCRYPTION_KEY` (`requireCardTokenKey`) and then calls `getDefaultPayment`: without the key or without a merchant token both answer 503 `PAYMENTS_UNAVAILABLE` before they write anything, so nobody pays while there is nowhere to keep his card. The list, the cancel and a free product never ask for the port. A variable that is set and malformed is another matter: it fails the import of the barrel, and with it every billing route.

**Starting a purchase.** The request names a price and a form (`autoRenew`), nothing else; the amount, the currency and the period come from the database. A price of 0 goes to the free grant ("A free product" below). For any other price the start first applies what this athlete has paid and nobody has applied ("The doors" below). Then `purchase-claim.ts` decides in one short transaction under an advisory lock of the athlete (`billing-purchase:<userId>`), with the pure rules of `purchase-rules.ts`: what the purchase is to his own subscription (`NEW`, `EXTENSION` or `PAY_NOW`), whether the product is for sale, and which of its plans he already pays for in another product. Only a `MONOBANK` subscription that is still open counts there (D-27): when it covers every plan the purchase is refused, when it covers some they come back in `alreadyPaid`, for the client to show before it sends the buyer to the page. The transaction writes a `Purchase` as `CLAIMED`, and only then, outside the lock, is Monobank called.

| Stage         | Meaning                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `CLAIMED`     | written before the call; holds its place for 30 s, after which the next start marks it `UNCONFIRMED`                     |
| `OPEN`        | Monobank answered; the invoice id (`providerRef`) and the page address are stored                                        |
| `UNCONFIRMED` | the outcome of `invoice/create` is unknown, or the claim ran out of time; no address left the server, blocks nobody      |
| `CLOSED`      | the invoice is known to be dead, or its payment was first seen already refunded in full                                  |
| `PAID`        | the payment is applied: the stage is written in the transaction that writes the money. A later refund does not change it |

A payment confirmed on an `UNCONFIRMED` or a `CLOSED` purchase makes it `PAID` like any other. `deliveredAt` says whether the program was delivered as well: a `PAID` purchase without it has work left. A `PAID` purchase that has neither `deliveredAt` nor a transaction was marked by the code of step 1.1b, which applied nothing; the next priced start applies it.

An athlete holds at most one payable page per training plan. His `CLAIMED` and `OPEN` purchases of the same product, or of one that shares a plan with it, stand in the way of a new one; a `PAID` one does not. `purchase-invoice.ts` settles an `OPEN` one by Monobank's status: the same request gets the same page back while it can be paid and more than a minute of its hour is left, and a new invoice is opened only once the old one is known to be dead (a payable or a declined one is removed first, and its status read again). A paid one is applied on the spot, and that start answers `PAYMENT_PROCESSING`; a refunded one is recorded, and the start goes on. A declined one is dead only when it was declined before the removal too and the removal was answered, or once its hour and 30 s are over; one that awaited payment and reads declined after the removal was being paid meanwhile, so the start answers 502. The next press settles it if Monobank answers the second removal, otherwise a press after the hour and 30 s. An `OPEN` purchase whose invoice Monobank does not read stays in the way, because it may have been paid; nothing ends such a record yet (step 1.3 below). An invoice lives one hour. Its return address (`/athlete/profile`) and its webhook address (`BILLING_WEBHOOK_PATH`, exported by the barrel: `/api/billing/monobank/webhook`) are built from `NEXT_PUBLIC_PLATFORM_URL`, never from a request header.

| Refusal                    | When                                                                                                                                                                                                                               |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 409 `ALREADY_SUBSCRIBED`   | his subscription to this product is `ACTIVE` and renews itself; `details.subscriptionId`                                                                                                                                           |
| 409 `NOT_FOR_SALE`         | the product, its plans, the price or the form cannot be sold, or a free product was used already; `details.reason` is one of `SaleRefusal`                                                                                         |
| 409 `ALREADY_COVERED`      | every plan of the product is already paid for; `details.coveredBy`                                                                                                                                                                 |
| 409 `PURCHASE_IN_PROGRESS` | another request is at Monobank right now, or died there less than 30 s ago; ask again                                                                                                                                              |
| 409 `PAYMENT_PROCESSING`   | an earlier invoice in the way is being paid, or this very start found it paid and applied it. It is answered once for an applied payment, so that a second press does not buy a second period; the next start sells by the new row |
| 503 `PAYMENTS_UNAVAILABLE` | the price is above 0 and the server has no merchant token or no `BILLING_ENCRYPTION_KEY`                                                                                                                                           |

A failing Monobank answers with the errors of the payment README, and an earlier invoice it did not close with a 502.

**A free product.** `purchase-free.ts` grants a price of 0 at once, without Monobank and without the variables. The sale rules are those of any purchase, the auto-renewing form is refused as `AUTO_RENEW_NOT_OFFERED`, and the rest happens as after a payment: a `PAID` purchase, a transaction of 0, a `FREE` subscription that does not renew, then the program and the coach. It is once for good: any row of that product, paid, granted, free or long over, refuses it as `FREE_ALREADY_USED` (one that renews itself answers `ALREADY_SUBSCRIBED`), and `canPay` in the list is false for it. The athlete's lock holds that under parallel requests, and the transaction's key `free:<userId>:<productId>` would without it. When the delivery failed, the same request finishes it and answers as granted.

**The list and the cancel.** The list only reads: it applies no payment, so it works without variables and network. `subscription-now.ts` applies a due end event in memory, so a lapsed row reads `EXPIRED` before anything has written it. `currentPrice` is what the next payment would cost, not what the athlete paid. A cancel takes an auto-renewing `ACTIVE` row or a `PAST_DUE` one; it answers 409 for an open row that does not renew and the current state for a repeat. The write is conditional on the state that was read, up to three attempts, and clears `cardToken`. Monobank is not called, because one card may stand behind several subscriptions of the athlete.

## Applying a payment

The webhook is a doorbell. Its body decides which purchase to look at and is kept in the ledger; what moves money is one `fetchPurchase` with our own token. `payment-settlement.ts` is the only way to apply a payment, for the webhook and for a start, so repeats, wrong orders and lost messages all end in the same question: what is true now, and what of it is not applied yet.

**The webhook** (`webhook.ts`, `webhook-ledger.ts`). The route reads the raw text once and passes it on with `x-sign`. `receive` checks the configuration, verifies the signature over that text, parses it, records the event and only then works. The event's key comes from the body, never from the signature: the invoice id, the status, the modified date, the returned sum and the stored card's status. The payload is stored with every `cardToken`, at any depth, replaced by `[REDACTED]`. An event that was already processed answers 200 without a call to Monobank.

| Message                                                                                                      | Answer                               | Event                                                                   |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------ | ----------------------------------------------------------------------- |
| over the limit of 300 a minute for one address (`SIGNED_WEBHOOK`)                                            | 429                                  | none                                                                    |
| the merchant token or the encryption key is missing                                                          | 503 `PAYMENTS_UNAVAILABLE`           | none                                                                    |
| no signature, a malformed or a wrong one                                                                     | 401                                  | none                                                                    |
| Monobank's key cannot be fetched                                                                             | the error of the payment README, 5xx | none                                                                    |
| genuine, and not an invoice we can read                                                                      | 502                                  | none: it cannot be cleaned of a token safely                            |
| a status that moves no money (`created`, `processing`, `hold`, `failure`, `expired`), whatever its reference | 200                                  | processed; only `expired` touches the purchase: it closes an `OPEN` one |
| `success` or `reversed`, worked                                                                              | 200                                  | processed                                                               |
| `success` or `reversed` with an unknown reference or none                                                    | 200                                  | processed, `UNKNOWN_PURCHASE`; a warning in the log                     |
| the invoice id, the reference, the amount or the currency is not the purchase's                              | 200                                  | processed, `INVOICE_MISMATCH`; reported as an error, a person looks     |
| our token does not read yet what the message says                                                            | 502                                  | unfinished, `NOT_CONFIRMED`                                             |
| the status read, the payment or the delivery failed                                                          | that error's 5xx                     | unfinished, with the error's code                                       |

An unfinished event has `processedAt` null. Monobank repeats whatever did not get a 200, three times in all by the safe reading of its documentation, and the repeat works the same event again. A settlement also finishes the earlier events of that purchase, those received before its status read began.

Every `success` and `reversed` is confirmed by the status read, because the signature proves Monobank's key and not that the invoice is ours (`src/infrastructure/payment/README.md`, "Outcomes that stay unknown"). No transaction is open and no lock is held during that call. A read that is ahead of the message is applied as it stands. The card is taken from the read as well, never from a body.

**Two transactions.** The money and the program are written apart, because a copy of a plan is thousands of inserts and must not be able to roll a payment back.

1. `payment-record.ts` writes the transaction, the subscription and the stage `PAID`, together with whatever was refunded (`payment-refund.ts`), under `TX_BUDGET_LONG`.
2. `purchase-delivery.ts` gives the program and the coach and sets `deliveredAt`, under `TX_BUDGET_BULK`.

A server that dies between them leaves a subscription without its program; the redelivery or the next start delivers it. Each step knows by a unique key or a marker that it was done: the transaction by `(provider, providerTxId, kind)`, the delivery by `deliveredAt`.

**The lock order**, the same everywhere: the athlete's advisory lock (`lockAthletePurchases`), then the subscription row (`FOR UPDATE`), then the inserts. The cancel does not take the athlete's lock; its write is conditional on the state it read, so one that meets a payment waits for the row, finds it changed and tries again over the new one. Two athletes who buy one plan share no lock.

**The period.** `applyPayment` of `paid-period.ts` is pure and is the one place that decides which days a payment buys. The payment's instant is the earliest of what a genuine `success` of that invoice told, what the status read names, and now; for a payment known only through its refund it is the invoice's creation. If access was open at that instant, the grace included, the period starts at the row's `currentPeriodEnd`; if it was closed, it starts at the payment. A late message therefore changes nothing. The length comes from the purchase record. `kyiv-calendar.ts` counts it on the wall calendar of `Europe/Kyiv`, keeps the local time of day and ends on the last day of a month that lacks the day. Each period counts from the start it has, so the day drifts: bought on 31 January by the month, 28 February, 28 March, 28 April.

**The row.** The state machine below decides the status, the dates and `autoRenew`. The other columns:

| The row at the payment                                                | `provider`, `priceId`      | `cardToken`                                                         |
| --------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------- |
| none, one-off, in the grace, expired, or cancelled before the payment | `MONOBANK`, the purchase's | the new card when the form renews and Monobank stored it, else null |
| renews itself, a one-off purchase                                     | kept                       | kept                                                                |
| renews itself, an auto-renewing purchase                              | `MONOBANK`, the purchase's | the new card, else the one it holds                                 |
| cancelled at or after the payment                                     | `MONOBANK`, the purchase's | null                                                                |

A `MANUAL` or a `FREE` row always becomes `MONOBANK` with the purchase's price; without them it would never count as cover. A renewing row that is left without a card keeps `autoRenew` and is logged as `billing.payment.card_missing`; a later message with a stored card fills it while the row is `ACTIVE`, renews and holds none.

**The program.** The delivery works through the product's bindings as they are at that moment. The boarding day is the Kyiv date of the delivery, not of the payment.

- `JOIN` enrolls the buyer into the bound plan, in the name of the plan's creator.
- `COPY` copies the plan for him (`copyPlanForAthlete`): a new `ACTIVE` plan of the same creator, named after the source and the athlete, its first week on the Monday of the boarding week and the gaps between weeks kept. The source is only read. An archived source is still copied, because he has paid.
- A repeat of a `COPY` brings his earlier copy back with its history, found by `PlanEnrollment.copiedFromPlanId`, removed enrollments included. A copy that the coach deleted is made anew.
- The creator becomes one of the athlete's coaches (`assignAthleteToCoach`); his other coaches stay. A buyer who is the creator gets no assignment.

Whether a live enrollment changes depends on the access at the payment. While it was open, the purchase is an extension and leaves a pause that the coach made, an archived copy and an enrollment without a subscription as they are. When it was closed, the purchase reopens: the pause ends, an archived copy is active again, and an enrollment that a coach made by hand follows the paid subscription from then on. A free product never takes such an enrollment over. Where two of his subscriptions cover one plan, the enrollment points at the one that ends later; one that renews counts as endless, and a tie changes nothing.

What cannot be delivered does not hold the rest back: `deliveredAt` is set and `billing.delivery.incomplete` is reported once, with ids and a reason (`PLAN_DELETED`, `PLAN_NOT_ACTIVE`, `PRODUCT_WITHOUT_PLANS`, `COACH_PROFILE_MISSING`). A database error is not such a case: it rolls the delivery back and leaves the purchase undelivered.

**A refund** is made by a person in Monobank's cabinet. It is recorded as one `REFUND` transaction per invoice, with a positive amount: the total returned so far, which only grows.

- A partial refund is a record and changes no access.
- A full one takes back the days of its own payment that are not used yet, at once. The row's end moves back by that many days and so do the payments that follow; `EXPIRED` when nothing is left. Auto-renewal goes off and the card leaves the row in every case, also when no day was left to take. The refund's `periodStart` and `periodEnd` are the days taken, null when there were none.
- A payment first seen when it was already refunded in full buys nothing: both transactions are recorded and the purchase is `CLOSED`.
- An enrollment whose subscription was refunded moves to another open subscription that covers its plan, by the rule of the later end.

**The doors.** A payment is applied by the first of these that meets it:

- the webhook and its redeliveries;
- the athlete's next priced start (`purchase-recovery.ts`). It looks at his purchases that are `PAID` and not delivered, at `OPEN` ones of products that are not in the way of this start, and at any with an unfinished event of a payment or a refund: at most five, the oldest first. It stops at its first failure, reports it as `billing.recovery.failed` and lets the start go on. A purchase whose payment is recorded and only the program is missing needs no call to Monobank. An invoice found expired is closed;
- the start's own rounds, for the `OPEN` purchases that are in the way.

No door asks about a `CLOSED` purchase that no message told of.

**What the log says.** Ids only: `billing.webhook.recorded`, `billing.webhook.unknown_purchase`, `billing.webhook.mismatch`, `billing.webhook.not_marked` (a failed message could not be marked as failed), `billing.payment.applied`, `billing.payment.refunded`, `billing.payment.card_missing`, `billing.purchase.delivered`, `billing.delivery.incomplete`, `billing.recovery.failed`. A mismatch, an incomplete delivery and a failed recovery also go to monitoring as errors (`billing-report.ts`).

## What else is here

`billing-schema.invariants.test.ts` proves the W0 constraints against a real database, each with the refused case and a legal neighbour for every column of a composite key: `(userId, productId)` and `providerSubscriptionId` on subscriptions, the three CHECKs (a price for every provider except `MANUAL`, a period of 1 to 365 units, an amount of 0 to 99 999 999 cents), `(provider, providerTxId, kind)` on transactions, `(provider, eventKey)` on webhook events, `(productId, planId)` on plan bindings and their cascade when a plan is hard-deleted, an enrollment keeping its row when its subscription is deleted, the `Restrict` from a subscription to its product and to its price, and the `Restrict` from a subscription and from a transaction to their user; it also proves that the Stripe-era columns and the `PriceInterval` type are gone. The cascades and restricts fire on hard deletes only: the application soft-deletes plans, users and products, so their deletes never reach these foreign keys. The fixtures live in `src/test/billing-helpers.ts`, and their cleanup deletes the ledger rows and the purchases of a buyer before the buyer. `purchase-record.invariants.test.ts` does the same for `Purchase`: its unique `providerRef` and its three `Restrict` foreign keys.

`card-token-cipher.ts` is the card-token cipher of D-20: an instance of `createTokenCipher` (`src/utils/token-cipher.ts`, AES-256-GCM with a random 12-byte IV and a 16-byte tag) keyed by `BILLING_ENCRYPTION_KEY`, a key of its own and never `MOBILE_PUBLISH_ENCRYPTION_KEY`. It exports `encryptCardToken(cardToken, userId)` and `decryptCardToken(payload, userId)`: the token is bound to the platform `userId` as associated data, so a ciphertext copied to another user's row does not decrypt. Decryption throws on a tampered payload, on one sealed under another key and on one sealed for another user. The cipher is built when the module is imported and only if the key is set, so a key that does not decode to 32 bytes fails the import instead of the first payment, while a server without a key loads everything and refuses the use: `requireCardTokenKey`, `encryptCardToken` and `decryptCardToken` throw `PaymentsUnavailableError`. Its key-identity test proves the instance uses its own key: a token it seals opens under the billing test key and not under the mobile-publish one.

`subscription-state-machine.ts` is the life of a subscription as a pure function: `applySubscriptionEvent(state, event)` returns the next state with its dates, or a refusal; its arrows for a payment and a refund are in `subscription-payments.ts`. The states are the four of `SubscriptionStatus` and `null` for "no row yet"; the events are a paid purchase, a paid renewal, a refunded payment, a declined renewal, the end of the grace, a cancel and the end of a period. It reads no clock, no database and no environment. The grace is `SUBSCRIPTION_GRACE_DAYS`, 48 hours from the declined charge. `graceEndsAt` is set only while `PAST_DUE`, and `endedAt` only while `EXPIRED`. The paid renewal and the declined one have no caller before 1.3.

A refusal has one of four reasons. `STALE` is a repeat or an event of a period already behind, and says only that the row does not move. `NOT_DUE` means the boundary has not come. `NO_TRANSITION` means the pair has no arrow. `UNAPPLIED_PAYMENT` means money arrived and moved nothing. On a payment `applyPayment` turns every refusal into an `InternalServerError`: after its own settling none can happen, and one that does leaves the event unfinished and reaches us. Whether a payment is a repeat is the ledger's question, answered before the machine is asked.

What a payment does to a row that is there, by the state at the payment's instant:

| Row                                                        | A paid purchase                                              | A paid renewal                    |
| ---------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------- |
| `ACTIVE`, one-off                                          | `ACTIVE`, in the purchase's form                             | `ACTIVE`, still one-off           |
| `ACTIVE`, renews itself                                    | `ACTIVE`, goes on renewing whatever the form                 | `ACTIVE`, renews                  |
| `PAST_DUE` in the grace                                    | `ACTIVE`, in the purchase's form; the owed period is settled | `ACTIVE`, renews                  |
| `CANCELED` or `EXPIRED`, cancelled before the payment      | `ACTIVE`, in the purchase's form                             | `CANCELED`, with the period added |
| `CANCELED` or `EXPIRED`, cancelled at or after the payment | `CANCELED`, with the period added                            | `CANCELED`, with the period added |
| `EXPIRED`, never cancelled                                 | `ACTIVE`, in the purchase's form                             | `ACTIVE`, in the row's form       |

A renewal without a row is refused. The machine checks the dates of an event itself: an invalid date, or a paid period that does not start before it ends, throws `InternalServerError`.

It cannot check the rest, so its callers owe it five things:

- A payment goes through `applyPayment`, with the payment's instant and never the moment a webhook was read. It applies the due end event first and picks the start.
- The dates of a period are fixed once, in the transaction that records the payment. Only a refund moves them afterwards, in the transaction that records the refund. Recomputed from the moved row they would extend it again, and the machine could not see it.
- The write holds the row's lock or is conditional on the state that was read.
- Before a cancel on a row that the access gate already closes and that is not `EXPIRED` yet, the caller first applies `period-ended` or `grace-ended`, then the event (`settleSubscription` picks the event). It keeps `endedAt` at the instant access closed, and the cancel that follows answers `NO_TRANSITION`, because nothing is left to cancel.
- A `MANUAL` or `FREE` row is created with `autoRenew: false`, or it never ends by itself.

A cancel carries no period, so only the endpoint's `Idempotency-Key` protects it from a late replay.

The admin product form still writes the product price through `endpoints/cms/product/admin.ts` until the billing admin of step 3.1.

## The shapes

- `ProductPlan` binds a product to a training plan with a `delivery`: `JOIN` enrolls the buyer into that plan, `COPY` clones the plan for the buyer and enrolls them into the copy.
- `Price` is `amountCents` + `currency` + `periodCount` / `periodUnit` + `autoRenew`, where `autoRenew` means the auto-renewing form is offered besides the one-off paid period.
- `Subscription` is one row per `(userId, productId)`. `provider` is `MONOBANK`, `MANUAL` or `FREE`; `status` is `ACTIVE`, `PAST_DUE`, `CANCELED` or `EXPIRED` and changes in place; `autoRenew` is the form the buyer chose; `priceId` is null only for a `MANUAL` grant. The `id` is our own cuid, and the provider's id, when there is one, is `providerSubscriptionId`.
- `Purchase` is one started purchase: the terms as they were sold (price, form, amount, currency, period), its `kind` (what it was when it was started, not what its payment will be applied as), its `stage`, `providerRef` (Monobank's invoice id, unique), `pageUrl`, `expiresAt` and `deliveredAt` (its program was delivered, or there is nothing more to deliver). Its `id` is the reference Monobank echoes. The terms are stored because a price row is edited in place.
- `Transaction` is unique on `idempotencyKey` and on `(provider, providerTxId, kind)`. The kind is part of the key because a refund shares the invoice id of the payment it reverses; it comes from the purchase record (`INITIAL` when it renews, else `ONE_OFF`), never from the row, which moves. `paidAt` is the instant of the payment or of the refund, null on older rows.
- `BillingWebhookEvent` is the inbound ledger, unique on `(provider, eventKey)`. `purchaseId` is the purchase that the body's reference names, when we hold it; `processedAt` is null while the event has work left, and `error` holds one of our own codes.
- `PlanEnrollment.subscriptionId` points at the subscription behind an enrollment; null means coach-granted access. `PlanEnrollment.copiedFromPlanId` names the plan that this enrollment's plan is a personal copy of; it holds a plan id only, so LMS learns nothing of Billing.

The three Stripe-era columns and the `PriceInterval` enum left the database with the contract half of W0 (migration `20261008120000_storefront_billing_w0_contract`); nothing in the schema refers to Stripe any more.

## What lands here, step by step

Step numbers follow `initiatives/storefront-billing/plan.md`. Route handlers stay in the apps; this folder holds the logic they call.

- **0.5, payment port, adapter and card-token cipher: done.** Of that step, only the cipher is in this folder. `src/infrastructure/payment/` holds `PaymentPort` and its one Monobank adapter (`createMonobankAdapter`, and `getDefaultPayment`, which builds it from `@repo/env/monobank` on first use); the billing contracts are in `packages/contracts/src/entities/billing/` and their mappers in `src/mappers/billing/`. Endpoints here receive the port through a factory, the DI seam `endpoints/storage/` uses, except that the factory takes a function that returns the port. Their tests pass a fake port to the factory and import the port type the way `src/infrastructure/payment/README.md` ("Files and wiring") says.
- **1.1a, the subscription state machine: done.** The access gate of the same step is in `src/authz/`.
- **1.1b, the first endpoints: done.** Start a purchase, cancel, my subscriptions ("The endpoints" above).
- **1.2, the webhook and applying a payment: done.** The webhook, the refund, the delivery of the program and the free product ("Applying a payment" and "A free product" above).
- **1.3, renewals, grace and reconciliation.** Charge the stored card when a period ends, move a failed renewal to `PAST_DUE` and an expired grace to `EXPIRED`, and repair a missed webhook from the provider's status.

  What applying a payment leaves to 1.3:

  - `applyPayment` takes a renewal too (`kind: "renewal"`); it has no caller yet.
  - Two work lists for the cron: events with `processedAt` null, and `PAID` purchases with `deliveredAt` null. Until then they wait for a redelivery or for the athlete's next priced start.
  - A `CLOSED` purchase is never asked about again unless a message tells of it, and a refund that no message told of is not noticed.
  - An `OPEN` purchase whose invoice expired is closed by a message only where Monobank sends one: its documentation promises `expired` for an invoice that stores the card, and none for a one-off. The others wait for the athlete's next start. One that Monobank no longer reads may have been paid and blocks its plans until a rule for it exists.
  - A row can renew without a card (`billing.payment.card_missing`), so a renewal can find nothing to charge.
  - When one of two subscriptions that cover a plan is cancelled, the enrollment still points at the one that was endless. It has to move to the one that ends later.
  - A period shorter than the grace, paid in the grace, starts at the old end and may be over when it is bought.

  What the purchase endpoints leave to 1.3:

  - An athlete in the grace may hold an open "pay now" page. Before the stored card is charged for the owed period, his open purchases of that product are settled, or he can pay twice.
  - Settling alone does not prevent that: a start settles outside the lock and can open a page while the charge is at Monobank. The charge needs a record of its own, written under the athlete's lock, that stands in the way of a start until its outcome is known. None exists today.

  The decline shape of a charge is unverified (SB-1 item 6), so 1.3 decides the mapping after a test-mode observation or the first production decline; until then a 4xx on a charge is an `InternalServerError` and the outcome of the charge is unknown (`src/infrastructure/payment/README.md`).

- **3.1 and 3.2, admin and coach.** Plan bindings, prices, the user billing panel and `MANUAL` grants; the payment state the coach roster reads through a billing-owned endpoint. Binding a plan to a second product while an athlete has both pages open leaves both payable until his next start. Whether a price may have a period shorter than the grace is open too (the last point of what 1.2 leaves to 1.3).

The access gate is not here. `resolveEnrollmentAccess` is in `src/authz/enrollment-access.ts` and is the only reader of subscription state outside Billing; LMS, Coaching and the mobile-compat shim stay Billing-blind (D-7): `.dependency-cruiser.cjs` refuses their imports of Billing's endpoints and mappers, of `src/infrastructure/payment/` and of the `billing` and `monobank` env modules, for the imports it sees (type-only ones escape it, see the payment README). Nothing stops a Prisma read of `PlanEnrollment.subscriptionId` or of the `subscription` relation, so reviews hold that line; the reads that ask the gate (the timetable, and the session check behind the session detail and the two athlete writes) take the fields by spreading `enrollmentAccessSelect`. `apps/platform` may import this folder's `index.ts` and nothing else of Billing, neither its mappers nor `src/infrastructure/payment/` (`platform-no-cms-billing`), and only from the `route.ts` files under `src/app/api/` and their tests, the legacy `v1/` excluded (`platform-billing-only-from-api-routes`). `apps/admin` and `apps/marketing` may import nothing of Billing (`admin-marketing-no-billing`), and none of the three apps the `billing` and `monobank` env modules (`apps-no-billing-env`).

## Rules for the code that lands here

- `Subscription.cardToken` never enters a contract, a mapper or an API response. It is stored encrypted with `encryptCardToken` and decrypted only where the card is charged or forgotten (D-20), and the plaintext must never reach a log line, a stored error or Sentry. It is taken from a status read under our own token, never from a webhook body or the ledger. `BillingWebhookEvent.error` and log lines carry our own codes, never the text of a Prisma, Postgres or provider error. The logger redacts the keys `cardToken`, `merchantToken` and `x-token`, and Sentry records no request to Monobank (the payment README, "Transport"). The page address of a purchase is a payable link: it is never logged either.
- Billing writes into LMS and IAM only through functions their owners export and that take its transaction: `copyPlanForAthlete`, `findPersonalCopy`, `boardAthlete`, `linkEnrollment` and `assignAthleteToCoach`. None of them knows of Billing (D-7).
- No lock and no transaction stays open over a call to Monobank.
- The wallet id sent to Monobank is the platform `userId`; there is no wallet column.
- The admin product delete is a soft delete (`src/db/client.ts`), so it never meets the `Restrict` from `Subscription.productId`. Step 3.1 decides what deleting a product with subscriptions means.
- Every mutation of a client takes an `Idempotency-Key` through the route factories (ADR 0036); the webhook has its ledger for that. Money stays integer cents. The key replays an answer and does not serialize parallel requests: a purchase has the athlete's lock for that, a cancel its conditional write.

**Do not put non-Billing endpoints here.** CMS, LMS, Coaching, and IAM each have their own folder.
