# Step 1.3b — the hand-check kit

The checklist as the owner gets it, then the commands it uses. The commands touch only rows whose ids begin with `cpaytest`, on the local database.

---

## Проверка писем и повтора оплаты

Ветка `claude/project-thread-6xoe7v`. Часть 1 идёт с локальным «банком» и локальным почтовым ящиком, наружу ничего не уходит. Часть 2 короткая, с тестовым режимом моно. Деньги не списываются ни в одной.

### Подготовка

В `apps/platform/.env.local` на время проверки (прежние значения сохрани, часть их нужна в части 2):

```
MONOBANK_API_URL=http://127.0.0.1:4714
MONOBANK_MERCHANT_TOKEN=local
BILLING_ENCRYPTION_KEY=<твой прежний ключ>
NEXT_PUBLIC_PLATFORM_URL=http://localhost:4711
CRON_SECRET=local-cron-secret
RESEND_BASE_URL=http://127.0.0.1:4715
RESEND_API_KEY=local
EMAIL_FROM=no-reply@example.com
```

Все терминалы открывай в корне репозитория.

**Терминал 1**, подготовка, потом в нём остаётся «банк»:

```sh
git fetch && git switch claude/project-thread-6xoe7v && git pull && pnpm install
task stack:up && task stack:migrate
pnpm --filter @repo/api-server exec tsx src/test/monobank-stub.ts
```

**Терминал 2**, почтовый ящик. Письма смотри на <http://127.0.0.1:4715>, новое всегда сверху, страницу обновляй сам:

```sh
pnpm --filter @repo/api-server exec tsx src/test/resend-stub.ts
```

**Терминал 3**, платформа:

```sh
pnpm --filter platform dev
```

**Терминал 4**, здесь пойдут все команды проверки. Открыл его заново: повтори эти две строки.

````sh
git show origin/main:initiatives/storefront-billing/step-1.3b-hand-check.md | sed '1,/^```bash$/d;/^```$/d' > /tmp/check-1.3b.sh
source /tmp/check-1.3b.sh
````

Должно напечатать «Команды готовы». Потом `fresh`: создаст товар за 1 UAH на 4 недели.

- `st` показывает подписку, оплаты и письма (время в UTC, в письмах киевское).
- `run` делает то, что Vercel на проде делает раз в час.
- `back '25 hours'` делает вид, что прошло 25 часов.
- `bank "$NO"` велит «банку» отклонить следующее списание, `bank "$ASK"` велит попросить подтверждение 3-D Secure. Команда действует на одно списание, дальше «банк» снова одобряет: набирай её перед каждым.

**Браузер.** Войди на <http://localhost:4711/login> как `demo-athlete@thedisciplineprogram.com` / `demo-athlete-12345` и вставь в консоль. После перезагрузки страницы вставь ещё раз.

```js
api = async (path, body) => {
  const r = await fetch(
    "/api/platform/athlete/" + path,
    body && {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify(body),
    },
  );
  return { http: r.status, ...(await r.json()) };
};
buy = (autoRenew = true) => api("purchases", { priceId: "cpaytest0000000000priceA", autoRenew });
mine = async () =>
  (await api("subscriptions")).subscriptions.find((s) => s.productTitle === "Pay test A");
retry = async () => ({
  ...(await api("subscriptions/" + (await mine()).id + "/retry", {})),
  left: (await mine()).retriesLeft,
});
cancel = async () => api("subscriptions/" + (await mine()).id + "/cancel", {});
```

### Часть 1. Локальный «банк»

1. **Покупка.** Браузер: `await buy()`, открой `pageUrl`, нажми «Pay». Терминал: `st`, подписка `ACTIVE`. Ящик: «Payment received».
2. **Списание отклонено.** Терминал, по одной строке: `bank "$NO"`, `back '28 days 2 hours'`, `run`, `st`. Подписка `PAST_DUE`. Ящик: «Payment failed», в нём 48 часов, до какого времени открыт доступ, и время нашего повтора (через 24).
3. **Сам повторил той же картой, снова отказ.** Терминал: `bank "$NO"`. Браузер: `await retry()`, ответ `DECLINED`, `left: 4`. Терминал: снова `bank "$NO"`. Браузер: `await retry()`, `left: 3`. Терминал: `st`, даты `grace_ends` и `next_charge` те же. Новых писем нет. Если вместо отказа пришло `PAID`, «банк» одобрил списание: набери `grace` и иди дальше.
4. **Банк просит подтверждение.** Терминал: `bank "$ASK"`. Браузер: `await retry()`, ответ `CONFIRM` и страница. Ещё раз `await retry()`: та же страница, второй не появилось. Открой её, нажми «Pay». Терминал: `st`, подписка `ACTIVE`. Ящик: «Renewed».
5. **Страницу подтверждения бросили.** Терминал: `grace` (сразу ставит неоплаченные 48 часов), `bank "$ASK"`. Браузер: `await retry()`, страницу не открывай. Терминал: `back '61 minutes'`, `run`, `st`: последняя оплата `CLOSED`, `CHALLENGE`. Браузер: `await retry()` теперь отвечает `PAID`.
6. **Новая карта после повышения цены.** Терминал: `bank "$NO"`, `back '28 days 2 hours'`, `run`, `price 2`. Браузер: `await buy()`, открой страницу: на ней прежняя цена, 1 UAH. Нажми «Pay». Терминал: `price 1`, `st`: `ACTIVE`, последняя оплата `PAY_NOW` за 1.
7. **Наш повтор тоже отклонён, доступ закрылся.** Терминал: `bank "$NO"`, `back '28 days 2 hours'`, `run`. Потом `bank "$NO"`, `back '25 hours'`, `run`. Ящик: «Your access is about to close». Потом `back '25 hours'`, `run`, `run`, `run`, `st`: `EXPIRED`, карты нет. Ящик: одно письмо «Your access is closed», а не три.
8. **Программу закрыли насовсем.** Терминал: `fresh`. Браузер: купи снова, как в пункте 1. Терминал: `back '26 days'`, `program ARCHIVED`, `run`, `st`: автопродление выключено. Ящик: «No more renewals». Терминал: `program ACTIVE`.
9. **Отмена и разовая покупка.** Терминал: `fresh`. Браузер: купи снова, потом `await cancel()`. Ящик: «Cancelled». Терминал: `fresh`. Браузер: `await buy(false)`, оплати. Терминал: `back '26 days'`, `run`. Ящик: «Ending on …».

### Часть 2. Тестовый режим моно

Верни в `.env.local` свой тестовый токен и адрес туннеля, `MONOBANK_API_URL` удали. Строки писем оставь, ящик пусть работает. Останови «банк», перезапусти платформу, в терминале 1 запусти `task stack:tunnel`. В терминале 4 сделай `fresh`, в браузере войди заново и снова вставь команды в консоль.

10. **Повтор настоящим списанием.** Браузер: `await buy()`, оплати тестовой картой. Терминал: `st`, дождись `ACTIVE`, потом `grace`. Браузер: `await retry()`. Ответ `PAID`, а если `IN_PROGRESS`, моно ещё думает: через минуту посмотри `st`. Должно быть `ACTIVE`, оплата `RENEWAL`, `ATHLETE`, `PAID`. Ящик: «Renewed».

В конце: `cleanup` в терминале 4, останови всё и верни прежний `.env.local`.

---

## The commands

This block stays the last one in the file and the only one marked `bash`: the checklist cuts it out by that.

```bash
db() { docker compose exec -T db psql -q -U postgres -d tdp "$@"; }

run() { curl -sS -H "Authorization: Bearer local-cron-secret" http://localhost:4711/api/cron/billing; echo; }

bank() { curl -sS -X POST http://127.0.0.1:4714/stub/next-charge -d "$1"; echo; }

NO='{"kind":"DECLINED","failureCode":"59"}'
ASK='{"kind":"CHALLENGE"}'

st() {
  db <<'SQL'
\echo ПОДПИСКА
SELECT status, "autoRenew" AS renews, "currentPeriodEnd"::timestamp(0) AS period_end, "graceEndsAt"::timestamp(0) AS grace_ends, "nextChargeAt"::timestamp(0) AS next_charge, "cardToken" IS NOT NULL AS card FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%';
\echo ОПЛАТЫ
SELECT kind, stage, "startedBy", "failureCode", "amountCents" / 100 AS uah FROM app_purchases WHERE "productId" LIKE 'cpaytest%' ORDER BY "createdAt";
\echo ПИСЬМА
SELECT e.kind, e.outcome, e."failureCode" FROM app_billing_emails e JOIN app_subscriptions s ON s.id = e."subscriptionId" WHERE s."productId" LIKE 'cpaytest%' ORDER BY e."createdAt";
SQL
}

back() {
  db -v gap="$1" <<'SQL'
BEGIN;
UPDATE app_subscriptions
SET "currentPeriodStart" = "currentPeriodStart" - :'gap'::interval,
    "currentPeriodEnd" = "currentPeriodEnd" - :'gap'::interval,
    "graceEndsAt" = "graceEndsAt" - :'gap'::interval,
    "nextChargeAt" = "nextChargeAt" - :'gap'::interval,
    "canceledAt" = "canceledAt" - :'gap'::interval,
    "endedAt" = "endedAt" - :'gap'::interval
WHERE "productId" LIKE 'cpaytest%';
UPDATE app_transactions
SET "periodStart" = "periodStart" - :'gap'::interval,
    "periodEnd" = "periodEnd" - :'gap'::interval,
    "paidAt" = "paidAt" - :'gap'::interval
WHERE "subscriptionId" IN (SELECT id FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%');
UPDATE app_purchases
SET "createdAt" = "createdAt" - :'gap'::interval,
    "expiresAt" = "expiresAt" - :'gap'::interval,
    "deliveredAt" = "deliveredAt" - :'gap'::interval,
    "checkedAt" = "checkedAt" - :'gap'::interval
WHERE "productId" LIKE 'cpaytest%';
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
    )
WHERE "subscriptionId" IN (SELECT id FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%');
COMMIT;
\echo Прошло: :gap
SQL
}

price() {
  db -v uah="$1" <<'SQL'
UPDATE app_prices SET "amountCents" = :uah * 100 WHERE id = 'cpaytest0000000000priceA';
\echo Цена товара A теперь :uah UAH
SQL
}

program() {
  db -v status="$1" <<'SQL'
UPDATE lms_training_plans SET status = :'status', "updatedAt" = now() WHERE id = 'cpaytest00000000000plan1' RETURNING name, status;
SQL
}

grace() {
  db <<'SQL'
UPDATE app_subscriptions
SET status = 'PAST_DUE',
    "currentPeriodStart" = date_trunc('milliseconds', now()) - interval '28 days 2 hours',
    "currentPeriodEnd" = date_trunc('milliseconds', now()) - interval '2 hours',
    "graceEndsAt" = date_trunc('milliseconds', now()) + interval '46 hours',
    "nextChargeAt" = date_trunc('milliseconds', now()) + interval '22 hours'
WHERE "productId" LIKE 'cpaytest%' AND status = 'ACTIVE' AND "cardToken" IS NOT NULL
RETURNING status, "graceEndsAt"::timestamp(0) AS grace_ends;
SQL
}

cleanup() {
  db <<'SQL'
BEGIN;
DELETE FROM app_billing_webhook_events WHERE "purchaseId" IN (SELECT id FROM app_purchases WHERE "productId" LIKE 'cpaytest%');
DELETE FROM app_purchases WHERE "productId" LIKE 'cpaytest%';
DELETE FROM app_transactions WHERE "subscriptionId" IN (SELECT id FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%');
DELETE FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%';
DELETE FROM app_products WHERE id LIKE 'cpaytest%';
DELETE FROM lms_training_plans WHERE id LIKE 'cpaytest%';
COMMIT;
\echo Тестовые данные удалены
SQL
}

fresh() {
  cleanup
  db <<'SQL'
BEGIN;
INSERT INTO lms_training_plans (id, "creatorId", status, name, "updatedAt")
SELECT 'cpaytest00000000000plan1', u.id, 'ACTIVE', 'Pay test: Group', now()
FROM users u JOIN app_coach_profiles c ON c."userId" = u.id
ORDER BY (u.email LIKE 'demo-coach@%') DESC, u."createdAt" LIMIT 1;
INSERT INTO app_products (id, slug, title, description, "updatedAt")
VALUES ('cpaytest00000000000prodA', 'pay-test-a', 'Pay test A', 'test', now());
INSERT INTO app_prices (id, "productId", "amountCents", currency)
VALUES ('cpaytest0000000000priceA', 'cpaytest00000000000prodA', 100, 'UAH');
INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt")
VALUES ('cpaytest00000000000bindA', 'cpaytest00000000000prodA', 'cpaytest00000000000plan1', 'JOIN', now());
COMMIT;
\echo Готово: товар A за 1 UAH на 4 недели, покупок нет
SQL
}

echo 'Команды готовы: fresh, st, run, back, bank, price, program, grace, cleanup'
```
