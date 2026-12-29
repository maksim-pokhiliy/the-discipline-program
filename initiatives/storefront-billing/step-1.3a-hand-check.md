# Step 1.3a — the hand-check kit

Passed by the owner on 2026-12-29. Kept because 1.3b needs the same scenes: a renewal, a decline, the grace, its end. The text is the checklist as he walked it; the branch it names is merged, so `main` takes its place. The six SQL files are below it: save each under its name in the root of the repository, do not commit them, delete them afterwards. They touch only rows whose ids begin with `cpaytest`, on the local database.

---

## Проверка автосписаний

Ветка `claude/billing-renewals`. Две части: первая с локальным «банком», он умеет отказывать; вторая с настоящим тестовым режимом моно. Деньги не списываются ни в одной.

### Часть 1. Локальный «банк», туннель не нужен

В `apps/platform/.env.local` на время проверки (старые значения сохрани, они нужны в части 2):

```
MONOBANK_API_URL=http://127.0.0.1:4714
MONOBANK_MERCHANT_TOKEN=local
BILLING_ENCRYPTION_KEY=<твой прежний ключ>
NEXT_PUBLIC_PLATFORM_URL=http://localhost:4711
CRON_SECRET=local-cron-secret
```

SQL-файлы из этой папки положи в корень репозитория (не коммить).

```bash
git fetch && git switch claude/billing-renewals && pnpm install
task stack:up && task stack:migrate
pnpm --filter @repo/api-server exec tsx src/test/monobank-stub.ts   # отдельный терминал
pnpm --filter platform dev                                          # ещё один
```

В третьем терминале, в корне репозитория, вставь команды-сокращения (живут, пока открыт терминал):

```bash
db()    { docker compose exec -T db psql -U postgres -d tdp "$@"; }
st()    { db < status.sql; }
back()  { db -v gap="$1" < shift.sql; }
run()   { curl -sS -H "Authorization: Bearer local-cron-secret" http://localhost:4711/api/cron/billing; echo; }
bank()  { curl -sS -X POST http://127.0.0.1:4714/stub/next-charge -d "$1"; echo; }
fresh() { db < cleanup.sql; db < setup.sql; }
NO='{"kind":"DECLINED","failureCode":"59"}'
```

`back '28 days 2 hours'` сдвигает даты подписки назад, то есть «прошло 28 дней». `run` делает то, что Vercel на проде будет делать раз в час.

Сначала `fresh`. Войди на `http://localhost:4711/login` как `demo-athlete@thedisciplineprogram.com` / `demo-athlete-12345` и вставь в консоль браузера:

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
  return { status: r.status, ...(await r.json()) };
};
buy = (x, autoRenew = true) =>
  api("purchases", { priceId: "cpaytest0000000000price" + x, autoRenew });
```

1. **Покупка.** `await buy("A")`, открой `pageUrl`, нажми «Pay». `st`: подписка `ACTIVE`, карта есть, на `/athlete` появилась программа.
2. **Продление.** Кнопок здесь нет, всё в третьем терминале, куда ты вставил команды-сокращения (открыл новый терминал: вставь их ещё раз). По одной строке:

   - `back '28 days 2 hours'` делает вид, что после покупки прошло 28 дней и период кончился.
   - `run` запускает списание, как это раз в час делает Vercel. В ответе должно быть `"paid":1`.
   - `st` печатает подписку и оплаты. Должна появиться вторая оплата, `RENEWAL`, а новый период начаться ровно там, где кончился старый.
   - `run` ещё раз: в ответе `"paid":0`, вторых денег не взяли.

   Дальше все пункты до 7 устроены так же: команды в третьем терминале, браузер только для покупки и чтобы посмотреть `/athlete`.

3. **Отказ.** `bank "$NO"`, `back '28 days 2 hours'`, `run`: `"declined":1`. `st`: `PAST_DUE`, льгота 48 часов, повтор через 24. Программа на `/athlete` открыта. Ещё раз `run`: ничего не списывается.
4. **Повтор прошёл.** `back '25 hours'`, `run`: снова `ACTIVE`.
5. **Два отказа и конец.** `bank "$NO"`, `back '28 days 2 hours'`, `run`. Потом `bank "$NO"`, `back '25 hours'`, `run`. Потом `back '25 hours'`, `run`: `"ended":1`. `st`: `EXPIRED`, карты больше нет, программа на `/athlete` закрыта.
6. **Программа закрыта совсем.** `fresh`, купи `A` заново, `db < archive.sql`, `back '28 days 2 hours'`, `run`: списания нет (`"notCharged":1`), подписка закончилась вместе с периодом.
7. **Моно не ответило, а деньги взяло.** `fresh`, купи `A`, `bank '{"kind":"NO_ANSWER"}'`, `back '28 days 2 hours'`, `run`: `"unanswered":1`, доступ открыт. Подожди 5 минут, `run`: платёж нашёлся, второго списания нет, подписка продлена.

### Часть 2. Настоящий тестовый режим моно

Верни в `.env.local` свой тестовый токен и адрес туннеля, `MONOBANK_API_URL` удали, `CRON_SECRET` оставь. Останови локальный «банк», перезапусти платформу, запусти `task stack:tunnel`. Затем `fresh`.

8. **Настоящее списание с карты.** `await buy("A")`, оплати тестовой картой. `back '28 days 2 hours'`, `run`. Если в ответе `"paid":1`, хорошо. Если `"unanswered":1`, моно ещё думает: через минуту посмотри `st`. Должна быть оплата `RENEWAL`, `PAID`.
9. **Возврат, сообщение о котором потерялось.** Останови туннель. Номер последнего счёта возьми из `st` (колонка `invoice`), затем:
   `node initiatives/storefront-billing/spike/mono-spike.mjs invoice:cancel --id <invoice>`
   Потом `db < ask-again.sql` (обычно каждую оплату перепроверяем раз в сутки) и `run`. В `st` появилась строка `REFUND`, автопродление выключено.

В конце: `db < cleanup.sql`, верни прежний `.env.local`, удали SQL-файлы из репозитория.

---

## The SQL files

### `setup.sql`

```sql
BEGIN;
INSERT INTO lms_training_plans (id, "creatorId", status, name, "updatedAt")
SELECT v.id, (SELECT u.id FROM users u JOIN app_coach_profiles c ON c."userId" = u.id
              ORDER BY (u.email LIKE 'demo-coach@%') DESC, u."createdAt" LIMIT 1), 'ACTIVE', v.name, now()
FROM (VALUES ('cpaytest00000000000plan1', 'Pay test: Group'),
             ('cpaytest00000000000plan2', 'Pay test: Personal'),
             ('cpaytest00000000000plan3', 'Pay test: Free')) AS v (id, name)
ON CONFLICT (id) DO NOTHING;
INSERT INTO training_weeks (id, "planId", "startDate", "updatedAt")
SELECT 'cpaytestweek' || p || w, 'cpaytest00000000000plan' || p,
       CASE p WHEN 2 THEN DATE '2026-01-05' ELSE date_trunc('week', now())::date END + 7 * w, now()
FROM generate_series(1, 3) p, generate_series(0, 1) w
ON CONFLICT DO NOTHING;
INSERT INTO training_days (id, "weekId", "dayOfWeek", "updatedAt")
SELECT w.id || d, w.id, d::"DayOfWeek", now()
FROM training_weeks w, unnest(ARRAY['MONDAY', 'WEDNESDAY', 'FRIDAY']) d
WHERE w.id LIKE 'cpaytestweek%'
ON CONFLICT DO NOTHING;
INSERT INTO training_sessions (id, "dayId", "order", "updatedAt")
SELECT d.id || 's', d.id, 0, now() FROM training_days d WHERE d.id LIKE 'cpaytestweek%'
ON CONFLICT DO NOTHING;
INSERT INTO training_blocks (id, "sessionId", "order", "updatedAt")
SELECT s.id || 'b', s.id, 0, now() FROM training_sessions s WHERE s.id LIKE 'cpaytestweek%'
ON CONFLICT DO NOTHING;
INSERT INTO app_products (id, slug, title, description, "updatedAt") VALUES
  ('cpaytest00000000000prodA', 'pay-test-a', 'Pay test A: group program', 'test', now()),
  ('cpaytest00000000000prodB', 'pay-test-b', 'Pay test B: personal copy', 'test', now()),
  ('cpaytest00000000000prodF', 'pay-test-f', 'Pay test F: free', 'test', now())
ON CONFLICT (id) DO NOTHING;
INSERT INTO app_prices (id, "productId", "amountCents", currency) VALUES
  ('cpaytest0000000000priceA', 'cpaytest00000000000prodA', 100, 'UAH'),
  ('cpaytest0000000000priceB', 'cpaytest00000000000prodB', 100, 'UAH'),
  ('cpaytest0000000000priceF', 'cpaytest00000000000prodF', 0, 'UAH')
ON CONFLICT (id) DO NOTHING;
INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt") VALUES
  ('cpaytest00000000000bindA', 'cpaytest00000000000prodA', 'cpaytest00000000000plan1', 'JOIN', now()),
  ('cpaytest00000000000bindB', 'cpaytest00000000000prodB', 'cpaytest00000000000plan2', 'COPY', now()),
  ('cpaytest00000000000bindF', 'cpaytest00000000000prodF', 'cpaytest00000000000plan3', 'JOIN', now())
ON CONFLICT (id) DO NOTHING;
COMMIT;
```

### `status.sql`

```sql
SELECT kind, stage, "failureCode", "providerRef" AS invoice FROM app_purchases WHERE "productId" LIKE 'cpaytest%' ORDER BY "createdAt";
SELECT t.kind, t."amountCents", t."periodStart", t."periodEnd" FROM app_transactions t JOIN app_subscriptions s ON s.id = t."subscriptionId" WHERE s."productId" LIKE 'cpaytest%' ORDER BY t."createdAt";
SELECT "productId", status, "autoRenew", "currentPeriodEnd", "graceEndsAt", "nextChargeAt", "endedAt", "cardToken" IS NOT NULL AS "hasCard" FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%';
```

### `shift.sql`

```sql
UPDATE app_subscriptions
SET "currentPeriodStart" = "currentPeriodStart" - :'gap'::interval,
    "currentPeriodEnd" = "currentPeriodEnd" - :'gap'::interval,
    "graceEndsAt" = "graceEndsAt" - :'gap'::interval,
    "nextChargeAt" = "nextChargeAt" - :'gap'::interval
WHERE "productId" LIKE 'cpaytest%' AND provider = 'MONOBANK'
RETURNING "productId", status, "currentPeriodEnd";
```

### `archive.sql`

```sql
UPDATE lms_training_plans SET status = 'ARCHIVED', "updatedAt" = now() WHERE id = 'cpaytest00000000000plan1' RETURNING name, status;
```

### `ask-again.sql`

```sql
UPDATE app_purchases SET "checkedAt" = NULL WHERE "productId" LIKE 'cpaytest%' RETURNING "providerRef", stage;
```

### `cleanup.sql`

```sql
BEGIN;
CREATE TEMP TABLE paytest_copies ON COMMIT DROP AS
  SELECT "planId" AS id FROM lms_plan_enrollments WHERE "copiedFromPlanId" LIKE 'cpaytest%';
DELETE FROM app_billing_webhook_events WHERE "purchaseId" IN (SELECT id FROM app_purchases WHERE "productId" LIKE 'cpaytest%');
DELETE FROM app_purchases WHERE "productId" LIKE 'cpaytest%';
DELETE FROM app_transactions WHERE "subscriptionId" IN (SELECT id FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%');
DELETE FROM app_subscriptions WHERE "productId" LIKE 'cpaytest%';
DELETE FROM app_products WHERE id LIKE 'cpaytest%';
DELETE FROM lms_training_plans WHERE id LIKE 'cpaytest%' OR id IN (SELECT id FROM paytest_copies);
COMMIT;
```
