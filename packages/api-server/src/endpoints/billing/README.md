# Billing endpoints

This directory is the Billing context's place in the endpoint layout of `docs/BOUNDED-CONTEXTS.md` (section 5). The model is ADR-0044's: Monobank behind a provider-agnostic core, one subscription per user and product, and products bound to training plans. The W0 schema is in place (migrations `20260928120000_storefront_billing_w0` and `20261008120000_storefront_billing_w0_contract`), the purchase record came with `20261227225222_storefront_billing_purchases`, the columns that applying a payment needs with `20261228034658_storefront_billing_payments`, those of the renewals with `20261228150512_storefront_billing_renewals`, and the payment port with its Monobank adapter is in `src/infrastructure/payment/`. An athlete can start a purchase, read his subscriptions and cancel one; the webhook turns a paid invoice into a subscription, a program and a coach, and takes a refunded one back. An hourly run charges the stored card when a period ends, ends what is not paid and finds what no message told of ("The hourly run" below).

## The endpoints

`index.ts` is the barrel, exported as `@repo/api-server/billing`. The athlete's routes are in `apps/platform/src/app/api/platform/athlete/`, and no screen calls them yet; the webhook's is `apps/platform/src/app/api/billing/monobank/webhook/route.ts`, public and signed; the run's is `apps/platform/src/app/api/cron/billing/route.ts`, called by Vercel every hour with `CRON_SECRET` as a bearer token.

| Route                                        | Calls                           | Answers                                                                                                                                                  |
| -------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST purchases`                             | `billingPurchaseApi.start`      | 201: `pageUrl` (Monobank's page), `expiresAt` and `alreadyPaid`; for a free product `pageUrl` and `expiresAt` are both `null`: nothing to pay, he has it |
| `GET subscriptions`                          | `billingSubscriptionApi.list`   | the athlete's subscriptions, newest first, each with `isAccessOpen`, `canCancel` and `canPay`                                                            |
| `POST subscriptions/[subscriptionId]/cancel` | `billingSubscriptionApi.cancel` | the subscription as it stands after the cancel                                                                                                           |
| `POST /api/billing/monobank/webhook`         | `billingWebhookApi.receive`     | 200 `{ received: true }`, or a refusal ("The webhook" below)                                                                                             |
| `GET /api/cron/billing`                      | `billingRunApi.run`             | 200 with the counts of the run; 401 without the secret, with a wrong one, and when none is set                                                           |

**Configuration.** The barrel loads without the billing and Monobank variables. A priced purchase and the webhook ask for the port through one function, which first checks `BILLING_ENCRYPTION_KEY` (`requireCardTokenKey`) and then calls `getDefaultPayment`: without the key or without a merchant token both answer 503 `PAYMENTS_UNAVAILABLE` before they write anything, so nobody pays while there is nowhere to keep his card. The run asks for it the same way; without it, it still ends what is due and charges nobody. The list, the cancel and a free product never ask for the port. A variable that is set and malformed is another matter: it fails the import of the barrel, and with it every billing route.

**Starting a purchase.** The request names a price and a form (`autoRenew`), nothing else; the amount, the currency and the period come from the database. A price of 0 goes to the free grant ("A free product" below). For any other price the start first applies what this athlete has paid and nobody has applied ("The doors" below). Then `purchase-claim.ts` decides in one short transaction under an advisory lock of the athlete (`billing-purchase:<userId>`), with the pure rules of `purchase-rules.ts`: what the purchase is to his own subscription (`NEW`, `EXTENSION` or `PAY_NOW`), whether the product is for sale, and which of its plans he already pays for in another product. Only a `MONOBANK` subscription that is still open counts there (D-27): when it covers every plan the purchase is refused, when it covers some they come back in `alreadyPaid`, for the client to show before it sends the buyer to the page. The transaction writes a `Purchase` as `CLAIMED`, and only then, outside the lock, is Monobank called.

| Stage         | Meaning                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLAIMED`     | written before the call; holds its place for 30 s, after which the next start marks it `UNCONFIRMED`                                                                               |
| `OPEN`        | Monobank answered; the invoice id (`providerRef`) and the page address are stored                                                                                                  |
| `UNCONFIRMED` | the outcome of `invoice/create` is unknown, or the claim ran out of time: no address left the server. Or the run gave a page up to a person ("The questions" below). Blocks nobody |
| `CLOSED`      | the invoice is known to be dead, or its payment was first seen already refunded in full                                                                                            |
| `PAID`        | the payment is applied: the stage is written in the transaction that writes the money. A later refund does not change it                                                           |

An automatic charge is a `Purchase` of kind `RENEWAL` and uses the same stages in its own way ("A charge" below).

A payment confirmed on an `UNCONFIRMED` or a `CLOSED` purchase makes it `PAID` like any other. `deliveredAt` says whether the program was delivered as well: a `PAID` purchase without it has work left. A `PAID` purchase that has neither `deliveredAt` nor a transaction was marked by the code of step 1.1b, which applied nothing; the next priced start or the run applies it.

**What is in the way.** An athlete holds at most one payable page per training plan. His `CLAIMED` and `OPEN` purchases of the same product, or of one that shares a plan with it, stand in the way of a new one (`purchase-in-the-way.ts`). A `PAID` one does not, except one of the same product whose program is not delivered: nobody is offered a second payment while the first one's program is missing, so that start answers `PAYMENT_PROCESSING`. An automatic charge that is still `CLAIMED` stands in the way as well, for as long as its outcome is unknown, and answers the same.

`purchase-page-settlement.ts` settles every `OPEN` one by Monobank's status (`purchase-invoice.ts`), one after the other. A new invoice is opened only once all of them are known to be dead:

| The invoice                                                       | What the start does                                                                                                                                             |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| awaits payment, same request, more than a minute of its hour left | gives the same page back                                                                                                                                        |
| awaits payment otherwise                                          | removes it and reads it again; it goes on when the invoice is dead, and answers 502 when it still awaits payment or now reads declined within its hour and 30 s |
| declined                                                          | removes it and reads it again; it is dead when it still reads declined and the removal was answered, or once its hour and 30 s are over; otherwise 502          |
| being paid, or the money is held                                  | `PAYMENT_PROCESSING`                                                                                                                                            |
| paid                                                              | applies it on the spot and answers `PAYMENT_PROCESSING`                                                                                                         |
| refunded                                                          | records it and goes on                                                                                                                                          |
| expired                                                           | closes the purchase and goes on                                                                                                                                 |
| paid, but its reference, amount or currency is not the purchase's | `PAYMENT_PROCESSING`; reported as a mismatch                                                                                                                    |
| cannot be read                                                    | answers with the error of the read. The purchase stays in the way, because it may have been paid, until the run gives it up a day after its hour                |

An invoice that awaited payment and reads declined after the removal was being paid meanwhile, hence the 502. The next press settles it if Monobank answers the second removal, otherwise a press after the hour and 30 s.

A page that fails, is being paid or does not match does not hide the next one; only an outage of Monobank ends the reads. The first problem met is then the answer. Each one except `PAYMENT_PROCESSING` is reported as `billing.recovery.failed` with the id of its purchase.

When the rules of the sale refuse a start, the `OPEN` purchases in its way are settled the same way before the refusal is answered, and a payable page among them is removed: a page may have been paid before the product left the sale. If one of them is paid or being paid the start answers `PAYMENT_PROCESSING`, otherwise the refusal stands, whatever failed in the settling.

**The addresses.** An invoice lives one hour. Its return address (`/athlete/profile`) and its webhook address (`BILLING_WEBHOOK_PATH`, exported by the barrel: `/api/billing/monobank/webhook`) are built from `NEXT_PUBLIC_PLATFORM_URL`, never from a request header.

| Refusal                    | When                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 409 `ALREADY_SUBSCRIBED`   | his subscription to this product is `ACTIVE` and renews itself; `details.subscriptionId`                                                                                                                                                                                                                                                                                                                                                                                               |
| 409 `NOT_FOR_SALE`         | the product, its plans, the price or the form cannot be sold, or a free product was used already; `details.reason` is one of `SaleRefusal`                                                                                                                                                                                                                                                                                                                                             |
| 409 `ALREADY_COVERED`      | every plan of the product is already paid for; `details.coveredBy`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 409 `PURCHASE_IN_PROGRESS` | another request is at Monobank right now, or died there less than 30 s ago, or the price became free or stopped being free during the start; ask again                                                                                                                                                                                                                                                                                                                                 |
| 409 `PAYMENT_PROCESSING`   | an earlier invoice in the way is being paid, or this very start found it paid and applied it, or a paid purchase of this product still waits for its program, or Monobank told of a payment of this product that could not be applied yet, or an automatic charge of a product that shares a plan with this one has no outcome yet. It is answered once for an applied and delivered payment, so that a second press does not buy a second period; the next start sells by the new row |
| 503 `PAYMENTS_UNAVAILABLE` | the price is above 0 and the server has no merchant token or no `BILLING_ENCRYPTION_KEY`                                                                                                                                                                                                                                                                                                                                                                                               |

A failing Monobank answers with the errors of the payment README, and an earlier invoice it did not close with a 502. A start that waits more than 4 s for the athlete's lock, because a payment of his is being applied, answers 503 `SERVICE_UNAVAILABLE` and leaves no new purchase; ask again.

**A free product.** `purchase-free.ts` grants a price of 0 at once, without Monobank and without the variables. The sale rules are those of any purchase, the auto-renewing form is refused as `AUTO_RENEW_NOT_OFFERED`, and the rest happens as after a payment: a `PAID` purchase, a transaction of 0, a `FREE` subscription that does not renew, then the program and the coach. It is once for good: any row of that product, paid, granted, free or long over, refuses it as `FREE_ALREADY_USED` (one that renews itself answers `ALREADY_SUBSCRIBED`), and `canPay` in the list is false for it. The athlete's lock holds that under parallel requests, and the transaction's key `free:<userId>:<productId>` would without it. When the delivery failed, the same request finishes it and answers as granted. So does a request for a product that had a price when he paid for it and is free now: his oldest paid and undelivered purchase of it is delivered, whatever it cost, and nothing is granted beside it. A `PAID` purchase without a recorded payment is left alone here, because only a status read can settle it.

**The list and the cancel.** The list only reads: it applies no payment, so it works without variables and network. `subscription-now.ts` applies a due end event in memory, so a lapsed row reads `EXPIRED` before anything has written it. `currentPrice` is what the next payment would cost, not what the athlete paid. A cancel takes an auto-renewing `ACTIVE` row or a `PAST_DUE` one; it answers 409 for an open row that does not renew and the current state for a repeat. A repeat writes one thing: when an auto-renewing payment of that product may still come (`CLAIMED`, `OPEN` or `UNCONFIRMED`), `canceledAt` moves to the repeat, so that the payment does not switch the renewal back on against his last word. The write is conditional on the state that was read, up to three attempts, and clears `cardToken`. When another subscription of his shares a plan with this one, the cancel also moves the enrollments to a cover that ends later (`enrollment-cover.ts`), under the athlete's lock. Monobank is not called, because one card may stand behind several subscriptions of the athlete.

## Applying a payment

The webhook is a doorbell. Its body decides which purchase to look at and is kept in the ledger; what moves money is one `fetchPurchase` with our own token. `payment-settlement.ts` is the only way to apply a payment, for the webhook, a start and the run, so repeats, wrong orders and lost messages all end in the same question: what is true now, and what of it is not applied yet.

**The webhook** (`webhook.ts`, `webhook-ledger.ts`). The route reads the raw text once and passes it on with `x-sign`. `receive` checks the configuration, verifies the signature over that text, parses it, records the event and only then works. The event's key comes from the body, never from the signature: the invoice id, the status, the modified date, the returned sum and the stored card's status. The key is read back later, for the told instant of a payment and for the status and the returned sum of an unfinished message, so its format is part of the stored data: a change of it has to go on reading the old keys. The payload is stored with every `cardToken`, at any depth, replaced by `[REDACTED]`. An event that was already processed answers 200 without a call to Monobank.

| Message                                                                                                      | Answer                               | Event                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| over the limit of 300 a minute for one address (`SIGNED_WEBHOOK`)                                            | 429                                  | none                                                                                                                                                                                                                                   |
| the merchant token or the encryption key is missing                                                          | 503 `PAYMENTS_UNAVAILABLE`           | none                                                                                                                                                                                                                                   |
| no signature, a malformed or a wrong one                                                                     | 401                                  | none                                                                                                                                                                                                                                   |
| Monobank's key cannot be fetched                                                                             | the error of the payment README, 5xx | none                                                                                                                                                                                                                                   |
| genuine, and not an invoice we can read                                                                      | 502                                  | none: it cannot be cleaned of a token safely                                                                                                                                                                                           |
| a status that moves no money (`created`, `processing`, `hold`, `failure`, `expired`), whatever its reference | 200                                  | processed; `expired` closes an `OPEN` purchase, and so does `failure` once the hour and 30 s of the page are over and our status read confirms it; that read is the only call to Monobank here, and when it fails the last row applies |
| `success` or `reversed`, worked                                                                              | 200                                  | processed                                                                                                                                                                                                                              |
| `success` or `reversed` with an unknown reference or none                                                    | 200                                  | processed, `UNKNOWN_PURCHASE`; a warning in the log                                                                                                                                                                                    |
| the invoice id, the reference, the amount or the currency is not the purchase's                              | 200                                  | processed, `INVOICE_MISMATCH`; reported as an error, a person looks                                                                                                                                                                    |
| our token does not read yet the status or the returned sum that the message tells                            | 502                                  | unfinished, `NOT_CONFIRMED`                                                                                                                                                                                                            |
| the status read, the payment or the delivery failed                                                          | that error's 5xx                     | unfinished, with the error's code                                                                                                                                                                                                      |

An unfinished event has `processedAt` null. Monobank repeats whatever did not get a 200, three times in all by the safe reading of its documentation, and the repeat works the same event again. A settlement also finishes the earlier events of that purchase, those received before its status read began. The exception: while an unfinished message of the invoice tells of a further status or of more returned money than the read shows, none of them is finished, so a repeated `success` cannot bury a refund. A stored card that the read does not show is no such fact: the payment is applied and the card counts as missing.

Every `success` and `reversed` is confirmed by the status read, because the signature proves Monobank's key and not that the invoice is ours (`src/infrastructure/payment/README.md`, "Outcomes that stay unknown"). No transaction is open and no lock is held during that call. A read that is ahead of the message is applied as it stands. The card is taken from the read as well, never from a body.

**Two transactions.** The money and the program are written apart, because a copy of a plan is thousands of inserts and must not be able to roll a payment back.

1. `payment-record.ts` writes the transaction, the subscription and the stage `PAID`, together with whatever was refunded (`payment-refund.ts`), under `TX_BUDGET_LONG`.
2. `purchase-delivery.ts` gives the program and the coach and sets `deliveredAt`, under `TX_BUDGET_BULK`.

A server that dies between them leaves a subscription without its program; the redelivery, the next start or the run delivers it. An automatic charge has nothing to deliver: the first transaction sets its `deliveredAt`. Each step knows by a unique key or a marker that it was done: the transaction by `(provider, providerTxId, kind)`, the delivery by `deliveredAt`.

Nothing inside the two is the client's fault, so whatever they raise leaves as a 5xx, for the webhook, a start and a free grant alike (`throwServerError`): a 4xx would tell the athlete that his request was wrong. The refusals of the free grant itself, such as `FREE_ALREADY_USED`, stay 409.

**The lock order**, the same everywhere: the athlete's advisory lock (`lockAthletePurchases`), then the subscription row (`FOR UPDATE`), then the inserts. A cancel takes the athlete's lock only when another subscription shares a plan. Its write is conditional on the state it read, so one that meets a payment waits for the row, finds it changed and tries again over the new one. Two athletes who buy one plan share no lock.

The wait is bounded, because Prisma's own limit does not cut a query that waits: 4 s in the claim of a start or of a charge, in the free grant, in a cancel that takes the lock and in an end, 30 s in the two transactions above and where the decline of a charge is written. `lockAthletePurchases` sets it as a `lock_timeout` of the transaction, so it holds for every later lock of that transaction, each on its own, and nothing of it stays on the connection. A wait that is cut answers 503 and rolls back; for the webhook the event stays unfinished and is repeated.

**The period.** `applyPayment` of `paid-period.ts` is pure and is the one place that decides which days a payment buys. The payment's instant is the earliest of what a genuine `success` of that invoice told, what the status read names, and now; for a payment known only through its refund it is the invoice's creation. If access was closed at that instant, the period starts at the payment. If it was open, the grace included, it starts at the row's `currentPeriodEnd`, with two exceptions that start it at the payment, so that nobody pays for days that are gone: the period from the old end would be over already, or our run was more than 48 hours late, counted from the old end to the first decline, for a charge without a decline to its payment. A purchase over a row that is still `ACTIVE` has no exceptions. A late message therefore changes nothing. The length comes from the purchase record. `kyiv-calendar.ts` counts it on the wall calendar of `Europe/Kyiv`, keeps the local time of day and ends on the last day of a month that lacks the day. Each period counts from the start it has, so the day drifts: bought on 31 January by the month, 28 February, 28 March, 28 April.

**The row.** The state machine below decides the status, the dates and `autoRenew`. The other columns:

| The row at the payment                                                | `provider`, `priceId`      | `cardToken`                                                         |
| --------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------- |
| none, one-off, in the grace, expired, or cancelled before the payment | `MONOBANK`, the purchase's | the new card when the form renews and Monobank stored it, else null |
| renews itself, a one-off purchase                                     | kept                       | kept                                                                |
| renews itself, an auto-renewing purchase                              | `MONOBANK`, the purchase's | the new card, else the one it holds                                 |
| cancelled at or after the payment                                     | `MONOBANK`, the purchase's | null                                                                |
| any, an automatic charge                                              | kept                       | kept, null when the row is cancelled                                |

A `MANUAL` or a `FREE` row always becomes `MONOBANK` with the purchase's price; without them it would never count as cover. A renewing row that is left without a card keeps `autoRenew` and is logged as `billing.payment.card_missing`; a later read with a stored card fills it while the row is `ACTIVE` or in its grace, renews and holds none, and only when that read is of the latest auto-renewing purchase on the row: the card of an earlier one, which a cancel may have removed, never comes back.

A buyer whose account was deleted before the payment was applied has paid all the same: the transaction and the period are recorded as ever, and the kind stays the purchase's. The row does not renew and holds no card.

A payment whose whole period is already over when it is applied is recorded like any other and reported once as `billing.payment.period_over`: he paid and got no day, so a person decides.

**The program.** The delivery works through the product's bindings as they are at that moment. The boarding day is the Kyiv date of the delivery, not of the payment.

- `JOIN` enrolls the buyer into the bound plan, in the name of the plan's creator.
- `COPY` copies the plan for him (`copyPlanForAthlete`): a new `ACTIVE` plan of the same creator, named after the source and the athlete, its first week on the Monday of the boarding week and the gaps between weeks kept. The source is only read. An archived source is still copied, because he has paid.
- A repeat of a `COPY` brings his earlier copy back with its history, found by `PlanEnrollment.copiedFromPlanId`, removed enrollments included. A copy that the coach deleted is made anew.
- The creator becomes one of the athlete's coaches (`assignAthleteToCoach`); his other coaches stay. A buyer who is the creator gets no assignment.

Whether a live enrollment changes depends on the access at the payment. While it was open, the purchase is an extension and leaves a pause that the coach made, an archived copy and an enrollment without a subscription as they are. When it was closed, the purchase reopens: the pause ends, an archived copy is active again, and an enrollment that a coach made by hand follows the paid subscription from then on. A free product never takes such an enrollment over. Where two of his subscriptions cover one plan, the enrollment points at the one that ends later; one that renews counts as endless, and a tie changes nothing.

What cannot be delivered does not hold the rest back: `deliveredAt` is set and `billing.delivery.incomplete` is reported once, with ids and a reason (`PLAN_DELETED`, `PLAN_NOT_ACTIVE`, `PRODUCT_WITHOUT_PLANS`, `COACH_PROFILE_MISSING`, `ATHLETE_DELETED`). For a deleted athlete that is the whole delivery: no enrollment, no copy and no coach. A database error is not such a case: it rolls the delivery back and leaves the purchase undelivered.

**A refund** is made by a person in Monobank's cabinet. It is recorded as one `REFUND` transaction per invoice, with a positive amount: the total returned so far, which only grows.

- A partial refund is a record and changes no access.
- A full one takes back the days of its own payment that are not used yet, at once. The row's end moves back by that many days and so do the payments that follow, except one that was itself refunded in full: its days are gone already, and its record keeps the period it had. The row is `EXPIRED` when nothing is left. Auto-renewal goes off and the card leaves the row in every case, also when no day was left to take. The refund's `periodStart` and `periodEnd` are the days taken, null when there were none.
- A payment first seen when it was already refunded in full buys nothing: both transactions are recorded and the purchase is `CLOSED`.
- An enrollment whose subscription was refunded moves to another open subscription that covers its plan, by the rule of the later end.

**The doors.** A payment is applied by the first of these that meets it:

- the webhook and its redeliveries;
- the athlete's next priced start (`purchase-recovery.ts`). It looks at his purchases that are `PAID` and not delivered, at `OPEN` ones of products that are not in the way of this start, and at any with an unfinished event of a payment or a refund: at most five. Those that miss only their program come first, because they need no call to Monobank; the rest follow. In each of the two groups the purchases of the asked product lead, then those an unfinished message tells of, then the oldest. An undelivered one with an unfinished message of a refund is settled by a status read and not just delivered. Every failure is reported as `billing.recovery.failed`, and the door goes on with the next purchase; only a status read that fails by an outage (a timeout, no connection, a 429 or a 5xx of Monobank) ends it. The start goes on, with two exceptions, both `PAYMENT_PROCESSING`: a payment of the asked product was applied here, or a message told of one that is not refunded and settling it failed. A page offered then could be paid a second time. A status read that Monobank rejects does not hold the start: a repeat would not help. An invoice found expired is closed, and a declined one once its hour and 30 s are over;
- the start's own rounds, for the `OPEN` purchases that are in the way, also when the sale is refused;
- the hourly run, for every athlete ("The questions" below).

No door asks about a `CLOSED` purchase that no message told of.

## The hourly run

`billing-run.ts`. Two runs at once, a missed run and a repeated one do no harm: every step reads what is due from the database and takes a record before it works on it. In this order:

1. **Deleted athletes** lose the card and the auto-renewal on every row.
2. **Ends** (`subscription-end.ts`): a one-off, `MANUAL` or `FREE` period and a cancelled one that are over, and a grace that ran out, become `EXPIRED`; the card leaves the row, and an enrollment that another open subscription covers moves to that one. At most 300 a run. A row whose charge has no outcome yet waits.
3. **Questions** to Monobank about whatever stands unfinished, at most 100.
4. **Charges** of the rows that are due, at most 100. They are skipped when the questions met an outage or a refused token.
5. **Refund checks** of the payments whose period still runs, at most 50, each once a day.

Steps 3 to 5 start nothing new 150 s after the run began; the rest waits for the next run. An outage or a refused token ends the list it met. What fails goes to the back of its list, so it hides nobody. Without the variables only steps 1 and 2 run. The answer and `billing.run.completed` carry the counts of every step, and `stoppedBy` says what cut a list short: `OUTAGE`, `REFUSED`, `LIMIT` or `TIME`.

### A charge

**Who is charged.** A `MONOBANK` row that renews itself, is past its `currentPeriodEnd` or in its grace, and whose `nextChargeAt` is empty or has passed. `renewal-claim.ts` reads it all again under the athlete's lock, and only then writes the charge, with the terms of his latest `PAID` auto-renewing purchase or charge, never those of the price row:

- a product or a program that is closed for good is not charged: the product is deleted or has no plan, or a plan the subscriber gets (for `COPY` his own copy) is deleted or archived, or the coach removed him from it. The renewal goes off and an `ACTIVE` row ends with its period, without a grace. A product off sale is charged, and so is a paused enrollment;
- an open page or a charge without an outcome, of any product that shares a plan, puts it off by 30 minutes;
- an `UNCONFIRMED` charge of the same owed period, or no sold terms, puts it off by a day and tells a person (`billing.renewal.held`);
- a row without a card: the invoice of his latest auto-renewing purchase is read once more. Still no card is a decline, without a call.

A charge moves `nextChargeAt` 24 hours ahead, whatever comes of it.

| Stage of a charge | Meaning                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `CLAIMED`         | written before the call; the outcome is not known. Blocks a start, a second charge and the end of the row        |
| `PAID`            | applied                                                                                                          |
| `CLOSED`          | not paid; `failureCode` says why                                                                                 |
| `UNCONFIRMED`     | a person has to look. No automatic charge of that period; a start is not blocked. A late answer still settles it |

**What counts as a decline.** Only a decline opens the grace of 48 hours, and the one repeat comes 24 hours after it. A decline of the repeat changes nothing: the grace runs out.

| What Monobank says                                                            | The charge                                           | The row                                              |
| ----------------------------------------------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------- |
| paid                                                                          | `PAID`                                               | the next period                                      |
| `failure` with a code of `charge-verdict.ts` or without one (`NO_CODE`)       | `CLOSED`                                             | the grace                                            |
| `processing` or `created` with a challenge address                            | `CLOSED`, `CHALLENGE`                                | the grace                                            |
| `failure` with any other code                                                 | `CLOSED`, the code                                   | unchanged, access open; charged again after 24 hours |
| the invoice expired                                                           | `CLOSED`, `EXPIRED`                                  | the same                                             |
| 401 or 403                                                                    | `CLOSED`, `HTTP_401` or `HTTP_403`                   | the same; the list ends                              |
| never asked: the card does not decrypt, or our own schema refuses the request | `CLOSED`, `CARD_UNREADABLE` or `REQUEST_INVALID`     | the same                                             |
| still in progress, without a challenge address                                | stays `CLAIMED`                                      | unchanged, access open; asked again                  |
| any other 4xx                                                                 | stays `CLAIMED`, `HTTP_<status>` and the bank's code | unchanged, access open                               |
| a 429, a 5xx, a timeout, no connection, a reply we cannot read                | stays `CLAIMED`                                      | unchanged, access open; the list ends                |
| another amount, currency or reference                                         | `UNCONFIRMED`, `MISMATCH`                            | unchanged, access open                               |

"Unchanged" in the grace means that the grace runs on. Five refusals of our own making or of an unknown kind (`CARD_UNREADABLE`, `REQUEST_INVALID`, another 4xx) end the charges of a run.

**Adding a code** to `charge-verdict.ts`. A code that is not there keeps the access open and is reported as `billing.renewal.not_by_card`, with the code as `failureCode`.

1. Look the code up in Monobank's documentation: whose fault is it?
2. The bank that issued the card: add it to `ISSUER_CODES`. The buyer: to `BUYER_CODES`. Monobank, our settings, our request, or both sides at once (82): leave it out.
3. Add it to the same list in `charge-verdict.test.ts`, and take it out of the others there.

No row needs a repair: the next charge comes by itself, and its decline opens the grace. The code of a `billing.renewal.refused` does not go there: Monobank refused the call itself, and what such a 4xx means is decided in `settleFailedCall` of `renewal.ts`.

### The questions

`reconciliation.ts` and `reconciliation-lists.ts`. Asked about: a `PAID` purchase without its program, any record with an unfinished message, an `OPEN` page 30 s past its hour, a `CLAIMED` charge older than 5 minutes, and for 30 days an `UNCONFIRMED` charge or page that is not a `MISMATCH` (a page only when it has an invoice id). Every run asks during the first day of a record, later once a day; a `CLAIMED` charge, and a page that is a day past its hour, are asked in every run. A message about a purchase we do not hold is finished as `UNKNOWN_PURCHASE` after a day, without a question.

A charge without an invoice id is looked for in Monobank's statement by our reference. A question gets its last answer a day after the charge was written, or a day after the hour of a page. An outage or a refused token is never that answer; it is asked again.

| A day later                                                                      | What the run does                                                                             |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| the statement does not hold the charge, and every item in it carries a reference | `CLOSED`, `NOT_FOUND`; a new charge follows                                                   |
| the statement leaves a doubt, or the invoice is unreadable or still in progress  | `UNCONFIRMED`, `NO_ANSWER`; no automatic charge of that period until a person ends it         |
| the page has no end                                                              | `UNCONFIRMED`, `NO_END`; it blocks nobody any more, and a late payment of it is still applied |

**Ending an `UNCONFIRMED` charge by hand.** The access of an `ACTIVE` row stays open meanwhile. Find the charge in Monobank's cabinet, by its time (`createdAt`) and amount, then run one of the two in the production database. Each has to say `UPDATE 1`.

The money was taken. Give the charge its invoice id; the next run reads it and applies the payment, as long as the charge is younger than 30 days:

```sql
UPDATE app_purchases
SET "providerRef" = '<invoice id>', "checkedAt" = NULL
WHERE id = '<purchase id>' AND kind = 'RENEWAL' AND stage = 'UNCONFIRMED' AND "providerRef" IS NULL;
```

The money was not taken, or was given back. Close the charge; the period is charged anew within a day, unless the row has ended. Never close a charge whose money was taken and kept, or he pays twice:

```sql
UPDATE app_purchases
SET stage = 'CLOSED'
WHERE id = '<purchase id>' AND kind = 'RENEWAL' AND stage = 'UNCONFIRMED';
```

`UPDATE 0` means that the charge is no longer `UNCONFIRMED`, or, from the first one, that it has its invoice id already: then the run asks about it once a day by itself. A `MISMATCH` is never asked about again, so only the second one ends it.

## What the log says

Ids and codes only. An error also goes to monitoring (`billing-report.ts`); a warning stays in the log. An error about one record comes once, unless the table says otherwise.

| Error                               | What a person does                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `billing.renewal.not_by_card`       | By `failureCode`. A number: "Adding a code" above. `HTTP_401`, `HTTP_403`: the merchant token is wrong, set a good one and deploy. `CARD_UNREADABLE`: `BILLING_ENCRYPTION_KEY` is not the key that sealed the card, put the old one back. `REQUEST_INVALID`: a fault in our code. `EXPIRED`, `UNREADABLE_CODE`: look at the invoice in the cabinet |
| `billing.renewal.refused`           | Monobank refused the call with a 4xx we do not know. Look the code up; if it means the card, teach it to `settleFailedCall`. The access stays open. After a day the statement closes the charge, and one new charge brings one new error a day                                                                                                     |
| `billing.renewal.unanswered`        | No answer for a day. `NOT_FOUND`: a new charge follows by itself; check in the cabinet that the first one took no money. `NO_ANSWER`: end the charge by hand, see above                                                                                                                                                                            |
| `billing.renewal.held`              | Once a day while it lasts. `cause` is `UNCONFIRMED_CHARGE`: end that charge by hand, see above. `NO_SOLD_TERMS`: a renewing row without any paid auto-renewing purchase; find out where it came from                                                                                                                                               |
| `billing.renewal.failed`            | An attempt broke off on our side. The next runs try again or ask about the charge; if it repeats, it is a fault in our code or the database                                                                                                                                                                                                        |
| `billing.subscription.end_failed`   | In every run until the end is written. The access closed on time all the same; if it repeats, look at the row and the database                                                                                                                                                                                                                     |
| `billing.purchase.page_without_end` | Look the invoice up in the cabinet. If it was paid, the run applies it once Monobank shows it again, for 30 days; after that refund it                                                                                                                                                                                                             |
| `billing.recovery.failed`           | A record could not be settled, by a start (every time) or by the run (a warning in the first day of the record, then an error at most once a day). It is tried again; if it repeats, compare the purchase with its invoice in the cabinet                                                                                                          |
| `billing.run.payments_unavailable`  | Once a run while a row is due: the token or the encryption key is missing. Set it and deploy                                                                                                                                                                                                                                                       |
| `billing.run.provider_unavailable`  | Once a run: Monobank did not answer. Nothing, unless it lasts for hours                                                                                                                                                                                                                                                                            |
| `billing.run.provider_refused`      | Once a run: Monobank refuses the merchant token (401 or 403). Set a good one and deploy                                                                                                                                                                                                                                                            |
| `billing.webhook.mismatch`          | An invoice does not match its purchase; `field` says in what. Compare the two in the cabinet and refund what is not ours to keep. A charge is ended by the second statement above. It may come again with another message                                                                                                                          |
| `billing.webhook.failed`            | At every failed delivery of a message. Monobank repeats it and the run works it as well; nothing, unless `billing.recovery.failed` follows                                                                                                                                                                                                         |
| `billing.webhook.not_marked`        | Nothing: the message stays unfinished and is worked again. The database failed at that moment                                                                                                                                                                                                                                                      |
| `billing.payment.period_over`       | He paid and got no day: refund him or give him the days                                                                                                                                                                                                                                                                                            |
| `billing.delivery.incomplete`       | He paid and a part of the program or the coach is missing; `missing` says which plan and why. Give it by hand or refund                                                                                                                                                                                                                            |

| Warning                                | What it means                                                                                                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `billing.renewal.declined`             | `CARD_MISSING`: the row has no card and Monobank shows none; the grace opened, or its repeat was used up. The same event as an information is a decline by the bank                        |
| `billing.renewal.charge_unconfirmed`   | the reply to a charge was lost; the run asks                                                                                                                                               |
| `billing.renewal.invoice_unread`       | the status of a charge could not be read: it is asked again. Or that of the purchase that may hold the card: after an outage it is asked again, otherwise the row counts as having no card |
| `billing.renewal.not_put_back`         | after a `billing.renewal.failed` the row could not be put off, so the next run takes it first                                                                                              |
| `billing.payment.card_missing`         | paid with auto-renewal, and no card came. If every purchase says so, card storage is off for our merchant: ask Monobank's support                                                          |
| `billing.webhook.unknown_purchase`     | a paid or refunded invoice whose reference is no purchase in this database, or that has none                                                                                               |
| `billing.purchase.invoice_unconfirmed` | an invoice may exist that nobody has the address of; nothing to do                                                                                                                         |
| `billing.purchase.invoice_not_removed` | an old page could not be removed; its status decides                                                                                                                                       |
| `billing.purchase.answer_too_late`     | Monobank answered a start after another one had taken its place; the late invoice is removed                                                                                               |

For information: `billing.run.completed`, `billing.renewal.paid`, `billing.renewal.declined`, `billing.subscription.ended`, `billing.payment.applied`, `billing.payment.refunded`, `billing.purchase.opened`, `billing.purchase.delivered`, `billing.webhook.recorded`.

## What else is here

`billing-schema.invariants.test.ts` proves the W0 constraints against a real database, each with the refused case and a legal neighbour for every column of a composite key: `(userId, productId)` and `providerSubscriptionId` on subscriptions, the three CHECKs (a price for every provider except `MANUAL`, a period of 1 to 365 units, an amount of 0 to 99 999 999 cents), `(provider, providerTxId, kind)` on transactions, `(provider, eventKey)` on webhook events, `(productId, planId)` on plan bindings and their cascade when a plan is hard-deleted, an enrollment keeping its row when its subscription is deleted, the `Restrict` from a subscription to its product and to its price, and the `Restrict` from a subscription and from a transaction to their user; it also proves that the Stripe-era columns and the `PriceInterval` type are gone. The cascades and restricts fire on hard deletes only: the application soft-deletes plans, users and products, so their deletes never reach these foreign keys. The fixtures live in `src/test/billing-helpers.ts`, and their cleanup deletes the ledger rows and the purchases of a buyer before the buyer. `purchase-record.invariants.test.ts` does the same for `Purchase`: its unique `providerRef` and its three `Restrict` foreign keys.

`card-token-cipher.ts` is the card-token cipher of D-20: an instance of `createTokenCipher` (`src/utils/token-cipher.ts`, AES-256-GCM with a random 12-byte IV and a 16-byte tag) keyed by `BILLING_ENCRYPTION_KEY`, a key of its own and never `MOBILE_PUBLISH_ENCRYPTION_KEY`. It exports `encryptCardToken(cardToken, userId)` and `decryptCardToken(payload, userId)`: the token is bound to the platform `userId` as associated data, so a ciphertext copied to another user's row does not decrypt. Decryption throws on a tampered payload, on one sealed under another key and on one sealed for another user. The cipher is built when the module is imported and only if the key is set, so a key that does not decode to 32 bytes fails the import instead of the first payment, while a server without a key loads everything and refuses the use: `requireCardTokenKey`, `encryptCardToken` and `decryptCardToken` throw `PaymentsUnavailableError`. Its key-identity test proves the instance uses its own key: a token it seals opens under the billing test key and not under the mobile-publish one.

`subscription-state-machine.ts` is the life of a subscription as a pure function: `applySubscriptionEvent(state, event)` returns the next state with its dates, or a refusal; its arrows for a payment and a refund are in `subscription-payments.ts`. The states are the four of `SubscriptionStatus` and `null` for "no row yet"; the events are a paid purchase, a paid renewal, a refunded payment, a declined renewal, the end of the grace, a cancel and the end of a period. It reads no clock, no database and no environment. The grace is `SUBSCRIPTION_GRACE_DAYS`, 48 hours from the declined charge. `graceEndsAt` is set only while `PAST_DUE`, and `endedAt` only while `EXPIRED`.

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
- `Subscription` is one row per `(userId, productId)`. `provider` is `MONOBANK`, `MANUAL` or `FREE`; `status` is `ACTIVE`, `PAST_DUE`, `CANCELED` or `EXPIRED` and changes in place; `autoRenew` is the form the buyer chose; `priceId` is null only for a `MANUAL` grant. `nextChargeAt` holds the next automatic charge back; null means "when the period ends". The `id` is our own cuid, and the provider's id, when there is one, is `providerSubscriptionId`.
- `Purchase` is one started purchase or one automatic charge: the terms as they were sold (price, form, amount, currency, period), its `kind` (`RENEWAL` for a charge; otherwise what the purchase was when it was started, not what its payment will be applied as), its `stage`, `providerRef` (Monobank's invoice id, unique), `pageUrl`, `expiresAt` and `deliveredAt` (its program was delivered, or there is nothing more to deliver), `checkedAt` (when the run last asked Monobank about it) and `failureCode` (why it ended or what went wrong first: Monobank's number or a code of ours, never a text). Its `id` is the reference Monobank echoes. The terms are stored because a price row is edited in place.
- `Transaction` is unique on `idempotencyKey` and on `(provider, providerTxId, kind)`. The kind is part of the key because a refund shares the invoice id of the payment it reverses; it comes from the purchase record (`RENEWAL` for an automatic charge, else `INITIAL` when it renews and `ONE_OFF` when it does not), never from the row, which moves. `paidAt` is the instant of the payment or of the refund, null on older rows.
- `BillingWebhookEvent` is the inbound ledger, unique on `(provider, eventKey)`. `purchaseId` is the purchase that the body's reference names, when we hold it; `processedAt` is null while the event has work left, and `error` holds one of our own codes.
- `PlanEnrollment.subscriptionId` points at the subscription behind an enrollment; null means coach-granted access. `PlanEnrollment.copiedFromPlanId` names the plan that this enrollment's plan is a personal copy of; it holds a plan id only, so LMS learns nothing of Billing.

The three Stripe-era columns and the `PriceInterval` enum left the database with the contract half of W0 (migration `20261008120000_storefront_billing_w0_contract`); nothing in the schema refers to Stripe any more.

## What lands here, step by step

Step numbers follow `initiatives/storefront-billing/plan.md`. Route handlers stay in the apps; this folder holds the logic they call.

- **0.5, payment port, adapter and card-token cipher: done.** Of that step, only the cipher is in this folder. `src/infrastructure/payment/` holds `PaymentPort` and its one Monobank adapter (`createMonobankAdapter`, and `getDefaultPayment`, which builds it from `@repo/env/monobank` on first use); the billing contracts are in `packages/contracts/src/entities/billing/` and their mappers in `src/mappers/billing/`. Endpoints here receive the port through a factory, the DI seam `endpoints/storage/` uses, except that the factory takes a function that returns the port. Their tests pass a fake port to the factory and import the port type the way `src/infrastructure/payment/README.md` ("Files and wiring") says.
- **1.1a, the subscription state machine: done.** The access gate of the same step is in `src/authz/`.
- **1.1b, the first endpoints: done.** Start a purchase, cancel, my subscriptions ("The endpoints" above).
- **1.2, the webhook and applying a payment: done.** The webhook, the refund, the delivery of the program and the free product ("Applying a payment" and "A free product" above).
- **1.3a, renewals, grace and reconciliation: done.** "The hourly run" above.
- **1.3b, the emails and the athlete's own retry.** "Try again" and "pay with a new card" call `renewSubscription` of `renewal.ts`, which makes one attempt for one subscription under the rules of the run and returns its outcome. It answers `NOT_DUE` while `nextChargeAt` lies ahead, and after a decline it does.
- **3.1 and 3.2, admin and coach.** Plan bindings, prices, the user billing panel and `MANUAL` grants; the payment state the coach roster reads through a billing-owned endpoint. Binding a plan to a second product while an athlete has both pages open leaves both payable until his next start.

The access gate is not here. `resolveEnrollmentAccess` is in `src/authz/enrollment-access.ts` and is the only reader of subscription state outside Billing; LMS, Coaching and the mobile-compat shim stay Billing-blind (D-7): `.dependency-cruiser.cjs` refuses their imports of Billing's endpoints and mappers, of `src/infrastructure/payment/` and of the `billing` and `monobank` env modules, for the imports it sees (type-only ones escape it, see the payment README). Nothing stops a Prisma read of `PlanEnrollment.subscriptionId` or of the `subscription` relation, so reviews hold that line; the reads that ask the gate (the timetable, and the session check behind the session detail and the two athlete writes) take the fields by spreading `enrollmentAccessSelect`. `apps/platform` may import this folder's `index.ts` and nothing else of Billing, neither its mappers nor `src/infrastructure/payment/` (`platform-no-cms-billing`), and only from the `route.ts` files under `src/app/api/` and their tests, the legacy `v1/` excluded (`platform-billing-only-from-api-routes`). `apps/admin` and `apps/marketing` may import nothing of Billing (`admin-marketing-no-billing`), and none of the three apps the `billing` and `monobank` env modules (`apps-no-billing-env`).

## Rules for the code that lands here

- `Subscription.cardToken` never enters a contract, a mapper or an API response. It is stored encrypted with `encryptCardToken` and decrypted only where the card is charged or forgotten (D-20), and the plaintext must never reach a log line, a stored error or Sentry. It is taken from a status read under our own token, never from a webhook body or the ledger. `BillingWebhookEvent.error` and log lines carry our own codes, never the text of a Prisma, Postgres or provider error. A read outside a transaction goes through `withMappedErrors`, so that no raw Prisma error leaves this folder. The logger redacts the keys `cardToken`, `merchantToken` and `x-token`, and Sentry records no request to Monobank (the payment README, "Transport"). The page address of a purchase is a payable link: it is never logged either.
- Billing writes into LMS and IAM only through functions their owners export and that take its transaction: `copyPlanForAthlete`, `findPersonalCopy`, `boardAthlete`, `reactivateCopy`, `linkEnrollment` and `assignAthleteToCoach`. None of them knows of Billing (D-7).
- No lock and no transaction stays open over a call to Monobank.
- The wallet id sent to Monobank is the platform `userId`; there is no wallet column.
- The admin product delete is a soft delete (`src/db/client.ts`), so it never meets the `Restrict` from `Subscription.productId`. Step 3.1 decides what deleting a product with subscriptions means.
- Every mutation of a client takes an `Idempotency-Key` through the route factories (ADR 0036); the webhook has its ledger for that. Money stays integer cents. The key replays an answer and does not serialize parallel requests: a purchase has the athlete's lock for that, a cancel its conditional write.

**Do not put non-Billing endpoints here.** CMS, LMS, Coaching, and IAM each have their own folder.
