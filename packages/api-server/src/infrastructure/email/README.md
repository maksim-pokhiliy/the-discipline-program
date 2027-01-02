# Email port

Transactional email delivery. Used for system-generated messages (password reset, email verification, welcome, payment receipts, coach-athlete notifications).

## Why a port?

Email vendors are commoditized and interchangeable at the "send a single transactional message" level. Binding the codebase directly to one vendor's SDK (as `@vercel/blob` was bound before 1.4.A) creates needless switching cost. The port fixes the shape we depend on; the adapter encapsulates the vendor.

## Shape

`EmailPort.send(input)` accepts `from`, `to` (single address or array), `subject`, `html`, optional `text` fallback, optional `replyTo`, optional `idempotencyKey` (Resend sends one key once within a day). Returns `{ id }` — the vendor-assigned message ID, useful for webhook correlation (bounces, complaints, delivery receipts). A failed send throws `EmailSendError` with the HTTP `status` (`null` without a reply) and a `code`. The codes are Resend's own names of its errors, passed on as they come, and three words of ours: `timeout` (no answer in 10 s), `unknown_error` (a reply without data and without a name) and, with the status 400, `invalid_api_key` (a malformed key, which Resend answers with 400 `validation_error` and the message `API key is invalid`; every other `validation_error` keeps its name). `deliverEmail` adds `unexpected_error` for anything else that was thrown, and `deliverInRequest` adds `not_awaited` for a send it did not wait for.

The shape is the largest common denominator across Resend / Postmark / Amazon SES / Mailgun / Sendgrid. All of them accept this exact input structure and return an opaque message ID.

## Vendor candidates

| Vendor   | Model            | Cost (10k/mo) | Webhook events                          | Notes                                                                  |
| -------- | ---------------- | ------------- | --------------------------------------- | ---------------------------------------------------------------------- |
| Resend   | Modern, DX-first | ~$20          | delivered / bounce / complaint / opened | Node SDK is tiny; React Email integration first-class; Vercel-adjacent |
| Postmark | Boring, reliable | ~$15          | delivered / bounce / complaint / opened | Best inbox reputation for transactional; strict on marketing content   |
| SES      | Raw infra        | ~$1           | via SNS: delivery / bounce / complaint  | Cheapest at scale; more setup (domain DKIM, SNS wiring); no DX layer   |
| Mailgun  | Middle ground    | ~$15          | delivered / failed / opened             | EU region option; fine API but less actively invested in recently      |

Live: **Resend** via `@repo/email/createResendEmailService`. React Email templates line up with our Next.js 16 stack, the SDK is a 2-liner, and the pricing tier makes sense for our scale. For the invites, the password reset, the letters of a changed address and the notifications of a lead and of a message a change of the vendor is a swap of the adapter. The billing emails need more: `endpoints/billing/email-sending.ts` reads Resend's codes and statuses (the two 409 names about a repeated key; 401, 403, 429 and the 400 `invalid_api_key` as a refusal of the sender), and `owed-email-truth.ts` counts on a key that is known for a day. The variables and the local mailbox (`src/test/resend-stub.ts`) are Resend's too.

## Open questions (deferred until vendor is chosen)

- **Template rendering.** Do we render HTML in-process (e.g. React Email → string) and pass it as `html`, or do we use the vendor's template engine and pass a template ID + merge vars? Current port shape assumes in-process rendering. If we go with vendor templates, `EmailPort.send` will need a discriminated union (`{ html } | { templateId, mergeVars }`) — this is a breaking change to the shape, but only affects the adapter layer until we have a domain consumer.
- **Bulk / batch send.** Mass marketing blasts are out of scope for transactional (that's a CRM concern, not this port). If we ever need 1k+ messages in one call, add a `sendBatch` method to the port. Until then, the single-message shape stays.
- **Reply-to threading.** Currently `replyTo` is a single address. Postmark supports multiple reply-to addresses; Resend does not. Default to single until proven insufficient.

## Adapter placement

The vendor is chosen: **Resend**, isolated to `@repo/email/createResendEmailService` (the ONLY file importing the `resend` SDK is `packages/email/src/client.ts`). api-server never imports `resend` directly.

The send layer is a set of functions with an internal cache, not a `defaultEmail` singleton injected via factory-DI. No endpoint injects an email port, so the simpler function style matches the live call sites:

1. `infrastructure/email/email-sender.ts` — the shared send module. Exposes:
   - `resolveEmailConfig({ required })` — reads `RESEND_API_KEY` / `EMAIL_FROM` / `EMAIL_REPLY_TO` from `@repo/env/email`. `required: true` throws `InternalServerError` when key/from are missing (loud-fail paths: invite, password reset); `required: false` returns `null` (best-effort paths: lead notification).
   - `getEmailService(config)` — one module-level service cache (`createResendEmailService` re-created only when the API key changes). Not in the barrel.
   - `sendTransactionalEmail({ template, props, to, required, logKey, logCtx })` — renders via `@repo/email`'s `renderEmail(template, props)` (subject lives on the descriptor), sends through the cached service, and swallows + logs send failures (`${logKey}_send_failed`); never throws on a send failure. `logCtx` is `Record<string, string>` and carries only non-PII ids — recipient email/name flow through `to`/`props`, never into a log line.
2. The `endpoints/**/send-*.ts` modules are thin wrappers: they build the per-template URL/props/recipient, then call `sendTransactionalEmail`, or `deliverInRequest` where the outcome is told (item 4): `deliverInvitationEmail`, `deliverChangedAddressEmail` and `sendContactNotificationEmail`. They keep their public exports (`sendInvitationEmail`, `sendPasswordResetEmail`, `sendLeadNotificationEmail`, plus `resolveInviteEmailConfig` / `resolveLeadEmailConfig` as one-line delegations to `resolveEmailConfig`) so consumers and test spies bind to the same names.
3. `infrastructure/email/email-delivery.ts` — `deliverEmail({ to, email, idempotencyKey })` for a sender that keeps its own record, the billing emails. It sends an email that is already rendered and returns the outcome: `SENT`, `NOT_CONFIGURED` or `FAILED` with Resend's HTTP `status` (`null` without a reply) and error `code`, never its message. It never throws on a send failure and logs nothing. Not in the barrel: billing imports it lazily (`endpoints/billing/email-sender-lazy.ts`), so a malformed email variable cannot fail a billing route.
4. `infrastructure/email/deliver-in-request.ts` — `deliverInRequest(input)`, which is `deliverEmail` for a sender whose caller waits for the answer: the letters of a changed address, the admin's repeat of an invitation and the letter about a message of the site. It waits 3 s at most, below the 5 s after which the clients repeat a request; a longer send is `FAILED` with the status `null` and the code `not_awaited`, and it may still arrive.

Which one to take: `sendTransactionalEmail` where nobody needs to know what became of the letter; `deliverInRequest` where the answer of a request, or its log line, tells it; `deliverEmail` where the sender keeps a record and tries again.

**A local mailbox.** `src/test/resend-stub.ts` is a small server that takes the emails instead of Resend and lists them; the SDK reads `RESEND_BASE_URL` (`docs/runbooks/local-stack.md`). Nothing in the product knows of it.

## Non-goals

- **Marketing / newsletter sends.** Different product, different tool (Mailchimp / Customer.io / Loops). Not this port.
- **Template authoring UI.** React Email lives in the marketing app if chosen; not an api-server concern.
- **Email parsing / inbound.** Contact form inbound is handled by a different mechanism (`endpoints/cms/contact/inbound.ts` posts to DB directly). If we ever need inbound parsing (e.g. "reply to this notification to add a comment"), that's a separate `InboundEmailPort`, not this one.
