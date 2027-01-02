# Step 2.1d — the hand-check kit

The checklist of the letter that reminds a buyer without a password, then the one command it adds to those of `step-2.1-hand-check.md`. Everything runs against the local Monobank and the local mailbox. The commands touch only what the kit of 2.1 touches: the rows whose ids begin with `cbuytest`, what was bought by them, and the accounts at `buy.example.com`, on the local database.

---

## Проверка письма-напоминания: шаг 2.1d

Занимает минут десять. Сайт и админка не нужны, только платформа, локальный «банк» и локальный почтовый ящик. Наружу ничего не уходит, деньги не списываются.

### Подготовка

В `apps/platform/.env.local` на время проверки, как в прошлый раз (прежние значения сохрани):

```
MONOBANK_API_URL=http://127.0.0.1:4714
MONOBANK_MERCHANT_TOKEN=local
BILLING_ENCRYPTION_KEY=<твой прежний ключ>
NEXT_PUBLIC_PLATFORM_URL=http://localhost:4711
NEXT_PUBLIC_MARKETING_URL=http://localhost:4710
CRON_SECRET=local-cron-secret
RESEND_BASE_URL=http://127.0.0.1:4715
RESEND_API_KEY=local
EMAIL_FROM=no-reply@example.com
```

Все терминалы открывай в корне репозитория.

**Терминал 1**, подготовка, потом в нём остаётся «банк»:

```sh
git fetch && git switch claude/project-thread-d2do0v && git pull && pnpm install
task stack:up && task stack:migrate && task stack:demo
pnpm --filter @repo/api-server exec tsx src/test/monobank-stub.ts
```

**Терминал 2**, почтовый ящик. Письма смотри на <http://127.0.0.1:4715>, новое всегда сверху, страницу обновляй сам:

```sh
pnpm --filter @repo/api-server exec tsx src/test/resend-stub.ts
```

**Терминал 3**, платформа (порт 4711):

```sh
pnpm --filter platform dev
```

**Терминал 4**, команды проверки. Открыл его заново: повтори эти две строки.

```sh
git show origin/main:initiatives/storefront-billing/step-2.1d-hand-check.md | sed '1,/^`\{3\}bash$/d;/^`\{3\}$/d' > /tmp/check-2.1d.sh
source /tmp/check-2.1d.sh
```

Должно напечатать «Команды готовы», вторая строка про `soon`. Потом `fresh`: создаст программу за 1 UAH на 4 недели.

- `start <адрес>` начинает покупку на украинском и печатает страницу оплаты, `start <адрес> en` на английском. После «Pay» браузер уходит на страницу сайта, которой ещё нет, и пишет, что сайт не открылся. Так и должно быть, копировать адрес в этот раз не нужно.
- `soon <адрес>` делает вид, что до конца оплаченного периода этого покупателя осталось два дня. `over <адрес>` делает вид, что период закончился.
- `run` делает то, что Vercel на проде делает раз в час. `st` показывает заказы, аккаунты, оплаты и письма.

### Проверка

1. **Купил, а пароль не поставил.** Терминал: `start forgot@buy.example.com`, оплати. В ящике «Оплату отримано: Перевірка покупки», его кнопку не нажимай. Терминал: `soon forgot@buy.example.com`, `run`. Ящик: сверху новое письмо «Встанови пароль до <дата>: Перевірка покупки». В нём до какого числа оплачено, что без пароля подписка не продолжится, и кнопка «Встановити пароль».
2. **Письмо одно.** Терминал: `run` ещё раз. Нового письма нет. Открой в приватном окне ссылку из первого письма, «Оплату отримано»: «Це посилання вже не діє». Работает только кнопка из напоминания.
3. **Пароль по кнопке.** Закрой приватное окно, открой новое и в нём кнопку из напоминания. Поставь пароль `buyer-12345678`: ты вошёл, тренировка на сегодня есть. Терминал: `over forgot@buy.example.com`, `run`. Ящик: «Підписку продовжено: Перевірка покупки». Терминал: `soon forgot@buy.example.com`, `run`: писем больше нет, у кого пароль стоит, тому не напоминаем.
4. **Напоминание не помогло, на английском.** Терминал: `start english@buy.example.com en`, оплати, `soon english@buy.example.com`, `run`. Ящик: «Set your password by <дата>: Buy test», тот же текст на английском. Пароль не ставь. Терминал: `over english@buy.example.com`, `run`, `st`: вторая оплата не взята, доступ `EXPIRED`. Ящик: «Not renewed: Buy test».

В конце: `cleanup` в терминале 4, останови всё и верни прежний `.env.local`.

---

## The commands

This block stays the last one in the file and the only one marked `bash`: the checklist cuts it out by that.

```bash
git show origin/main:initiatives/storefront-billing/step-2.1-hand-check.md | sed '1,/^`\{3\}bash$/d;/^`\{3\}$/d' > /tmp/check-2.1.sh
source /tmp/check-2.1.sh

soon() {
  db -v email="$1" <<'SQL'
BEGIN;
CREATE TEMP TABLE shift ON COMMIT DROP AS
SELECT s.id, s."userId", s."productId", s."currentPeriodEnd" - now() - interval '2 days' AS gap
FROM app_subscriptions s JOIN users u ON u.id = s."userId"
WHERE u.email = :'email' AND s."productId" LIKE 'cbuytest%';
UPDATE app_subscriptions s
SET "currentPeriodStart" = s."currentPeriodStart" - gap, "currentPeriodEnd" = s."currentPeriodEnd" - gap, "nextChargeAt" = s."nextChargeAt" - gap
FROM shift WHERE s.id = shift.id;
UPDATE app_transactions t
SET "periodStart" = t."periodStart" - gap, "periodEnd" = t."periodEnd" - gap, "paidAt" = t."paidAt" - gap
FROM shift WHERE t."subscriptionId" = shift.id;
UPDATE app_purchases p
SET "createdAt" = p."createdAt" - gap, "expiresAt" = p."expiresAt" - gap, "deliveredAt" = p."deliveredAt" - gap, "checkedAt" = p."checkedAt" - gap
FROM shift WHERE p."userId" = shift."userId" AND p."productId" = shift."productId";
\pset tuples_only on
SELECT CASE count(*) WHEN 0 THEN 'Покупки с этим адресом нет' ELSE 'До конца оплаченного периода два дня' END FROM shift;
COMMIT;
SQL
}

echo 'И ещё одна: soon'
```
