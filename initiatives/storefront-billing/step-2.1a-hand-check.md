# Step 2.1a — the hand-check kit

**Replaced on 2026-12-31 by `step-2.1-hand-check.md`**, one checklist for 2.1a, 2.1b and 2.1c. This one fits the branch of 2.1a alone.

The checklist as the owner gets it, then the commands it uses. The commands touch only the rows whose ids begin with `cbuytest`, what was bought by them, and the accounts with an address at `buy.example.com`, on the local database.

---

## Проверка покупки без аккаунта

Ветка `claude/project-thread-d2do0v`. Модалки и страницы на сайте ещё нет, их делает 2.2, поэтому покупку вместо сайта начинает команда в терминале. Часть 1 идёт с локальным «банком» и локальным почтовым ящиком, наружу ничего не уходит. Часть 2 короткая, с тестовым режимом моно. Деньги не списываются ни в одной.

### Подготовка

В `apps/platform/.env.local` на время проверки (прежние значения сохрани, часть их нужна в части 2):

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

**Терминал 3**, платформа:

```sh
pnpm --filter platform dev
```

Сайт (порт 4710) не запускай.

**Терминал 4**, здесь пойдут все команды проверки. Открыл его заново: повтори эти две строки.

````sh
git show origin/main:initiatives/storefront-billing/step-2.1a-hand-check.md | sed '1,/^```bash$/d;/^```$/d' > /tmp/check-2.1a.sh
source /tmp/check-2.1a.sh
````

Должно напечатать «Команды готовы». Потом `fresh`: создаст программу за 1 UAH на 4 недели.

- `start <адрес>` начинает покупку, как это сделает сайт, и печатает страницу оплаты.
- После оплаты браузер уходит на `http://localhost:4710/purchase?secret=…` и пишет, что сайт не открылся. Так и должно быть: этой страницы ещё нет. Скопируй адрес из адресной строки целиком и набери `took '<адрес>'`, кавычки обязательны. Дальше команды говорят про эту покупку.
- `status` спрашивает то, что покажет страница после оплаты. `fix <адрес>` исправляет адрес, `letter` шлёт письмо ещё раз.
- `st` показывает заказы, аккаунты, оплаты и письма.
- `run` делает то, что Vercel на проде делает раз в час. `pass '61 minutes'` делает вид, что прошёл 61 минута.

### Часть 1. Локальный «банк»

1. **Новый человек платит.** Терминал: `start new@buy.example.com`, потом `st`: заказ `OPEN`, аккаунтов нет. Открой страницу оплаты, нажми «Pay», скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`, программа, сумма, до какого числа доступ, `hasPassword: false`. Потом `st`: заказ `PAID`, появился аккаунт, оплата `PAID`.
2. **Письмо и вход.** Ящик: «Payment received» с кнопкой «Set your password». Открой её ссылку в приватном окне, поставь пароль `buyer-12345678`. Ты вошёл, на сегодня и на завтра тренировка «Проверка покупки». Терминал: `fix other@buy.example.com`: `PASSWORD_SET`, у аккаунта с паролем адрес так не меняют.
3. **Карта отклонена, человек ушёл.** Терминал: `start left@buy.example.com`. На странице нажми «Decline», скопируй адрес. Терминал: `took '<адрес>'`, `status`, через 11 секунд ещё раз `status`: `NOT_PAID` и всё, что нужно, чтобы модалка открылась заново уже заполненной. Потом `pass '61 minutes'`, `run`, `st`: заказ `CLOSED`, аккаунта `left@buy.example.com` нет.
4. **Ошибся в адресе.** Терминал: `start wrong@buy.example.com`, оплати, скопируй адрес, `took '<адрес>'`, `fix right@buy.example.com`: `FIXED`. Ящик: сверху письмо на `right@buy.example.com`, его ссылка открывает «Set your password» (пароль не ставь). Ссылка из предыдущего письма, на `wrong@buy.example.com`, открывает «Invite no longer valid». Терминал: `st`: аккаунт один, с новым адресом.
5. **Чужой адрес не забрать.** Терминал, та же покупка: `fix demo-athlete@thedisciplineprogram.com`: `WRITE_TO_US`, адрес занят. `st`: ничего не изменилось.
6. **Купил, а пароль не поставил.** Терминал: `start late@buy.example.com`, оплати, адрес копировать не нужно. Снова `start late@buy.example.com`: вместо второй оплаты `SET_PASSWORD`, в ящике ещё одно письмо. Терминал: `old_links late@buy.example.com`, письмам теперь 73 часа. Открой ссылку из верхнего письма: «This link no longer works» и кнопка «Send a new letter». Нажми: в ящике новое письмо, его ссылка открывает «Set your password».
7. **Аккаунт уже есть.** Терминал: `start demo-athlete@thedisciplineprogram.com`: вместо страницы оплаты `SIGN_IN` и адрес на платформе. Открой его в новом приватном окне: обычный вход. Войди как `demo-athlete@thedisciplineprogram.com` / `demo-athlete-12345`: сразу страница оплаты. Нажми «Pay», скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`, `hasPassword: true`. В том же окне открой адрес платформы ещё раз: второй оплаты нет, браузер уходит на `http://localhost:4710/storefront?…purchase=ALREADY_YOURS…`.
8. **Банк не сообщил об оплате.** Терминал: `lost`, `start lost@buy.example.com`, оплати, скопируй адрес, `took '<адрес>'`, `status`: `CHECKING`, через пару секунд ещё раз `status`: `RECEIVED`. Письмо в ящике.
9. **Вернули деньги.** Терминал: `refund`, `status`: `NOT_PAID`. `st`: у `lost@buy.example.com` доступ `EXPIRED`. `letter`: отказ `GONE`, писать не о чем.

Одно здесь не показать: человек, который ушёл со страницы оплаты, ничего не нажав. Моно закрывает такую страницу через час сам, а локальный «банк» этого не умеет, поэтому у него заказ останется `OPEN`. Аккаунта нет и тут, закрытие проверено тестами. Заказы без оплаты удаляются через 30 дней.

### Часть 2. Тестовый режим моно

Верни в `.env.local` свой тестовый токен, `NEXT_PUBLIC_PLATFORM_URL` поставь адрес туннеля `https://mono-dev.thedisciplineprogram.com`, `MONOBANK_API_URL` удали. Остальное оставь, ящик пусть работает. Останови «банк», перезапусти платформу, в терминале 1 запусти `task stack:tunnel`.

10. **Настоящая страница моно.** Терминал 4: `cleanup`, `fresh`, `start mono@buy.example.com`. Открой страницу, оплати тестовой картой, скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`. Ящик: письмо, его ссылка ведёт на адрес туннеля и открывает «Set your password». Если вместо страницы оплаты пришла ошибка, пришли мне её: я не мог проверить, примет ли моно адрес возврата `localhost`. На проде там адрес сайта.

В конце: `cleanup` в терминале 4, останови всё и верни прежний `.env.local`.

---

## The commands

This block stays the last one in the file and the only one marked `bash`: the checklist cuts it out by that.

```bash
SITE=http://localhost:4710
PLATFORM=http://localhost:4711
SECRET=

db() { docker compose exec -T db psql -q -U postgres -d tdp "$@"; }

show() {
  node -e '
let text = "";
process.stdin.on("data", (part) => (text += part)).on("end", () => {
  try {
    const { pageUrl, signInUrl, ...answer } = JSON.parse(text);
    console.dir(answer, { depth: null });
    const address = pageUrl ?? signInUrl;
    if (address) console.log(`\nОткрой: ${address}\n`);
  } catch {
    console.log(text || "Платформа не ответила: терминал 3 работает?");
  }
});'
}

order() {
  curl -sS -X POST "$PLATFORM/api/billing/orders$1" -H "Origin: $SITE" -H 'Content-Type: application/json' -d "$2" | show
}

start() {
  order '' '{"priceId":"cbuytest0000000000pricea","autoRenew":true,"name":"Проверка","email":"'"$1"'","locale":"uk"}'
}

took() {
  SECRET=$(node -e 'console.log(/secret(?:=|%3D)([\w-]+)/.exec(process.argv[1])?.[1] ?? "")' "$1")
  if [ -n "$SECRET" ]; then echo 'Записано, дальше команды про эту покупку'; else echo 'В адресе нет secret: скопируй его целиком и поставь кавычки'; fi
}

status() { order /status '{"secret":"'"$SECRET"'"}'; }

fix() { order /email '{"secret":"'"$SECRET"'","email":"'"$1"'"}'; }

letter() { order /letter '{"secret":"'"$SECRET"'"}'; }

run() { curl -sS -H 'Authorization: Bearer local-cron-secret' "$PLATFORM/api/cron/billing"; echo; }

lost() { curl -sS -X POST http://127.0.0.1:4714/stub/next-page -d '{"kind":"PAID_MESSAGE_LOST"}'; echo; }

refund() {
  local id
  id=$(db -At -c "SELECT id FROM app_purchase_orders WHERE stage = 'PAID' AND \"productId\" LIKE 'cbuytest%' ORDER BY \"createdAt\" DESC LIMIT 1")
  curl -sS -X POST http://127.0.0.1:4714/stub/refund -d '{"reference":"'"$id"'"}' > /dev/null && echo 'Деньги за последнюю покупку вернули'
}

st() {
  db <<'SQL'
\echo ЗАКАЗЫ
SELECT email, stage, "isAccountOpened" AS opened_account, "failureCode" AS code FROM app_purchase_orders WHERE "productId" LIKE 'cbuytest%' ORDER BY "createdAt";
\echo АККАУНТЫ ПОКУПАТЕЛЕЙ
SELECT email, password IS NOT NULL AS has_password FROM users WHERE email LIKE '%@buy.example.com' ORDER BY "createdAt";
\echo ОПЛАТЫ
SELECT u.email, p.stage, p."amountCents" / 100 AS uah, s.status AS access, s."currentPeriodEnd"::date AS until FROM app_purchases p JOIN users u ON u.id = p."userId" LEFT JOIN app_subscriptions s ON s."userId" = p."userId" AND s."productId" = p."productId" WHERE p."productId" LIKE 'cbuytest%' ORDER BY p."createdAt";
\echo ПИСЬМА
SELECT u.email, e.kind, e.outcome FROM app_billing_emails e JOIN app_subscriptions s ON s.id = e."subscriptionId" JOIN users u ON u.id = s."userId" WHERE s."productId" LIKE 'cbuytest%' ORDER BY e."createdAt";
SQL
}

pass() {
  db -v gap="$1" <<'SQL'
UPDATE app_purchase_orders
SET "createdAt" = "createdAt" - :'gap'::interval, "checkedAt" = "checkedAt" - :'gap'::interval
WHERE "productId" LIKE 'cbuytest%';
UPDATE app_purchases
SET "createdAt" = "createdAt" - :'gap'::interval, "expiresAt" = "expiresAt" - :'gap'::interval, "checkedAt" = "checkedAt" - :'gap'::interval
WHERE "productId" LIKE 'cbuytest%';
\echo Прошло: :gap
SQL
}

old_links() {
  db -v email="$1" <<'SQL'
UPDATE app_user_invite_tokens t
SET "createdAt" = t."createdAt" - interval '73 hours', "expiresAt" = t."expiresAt" - interval '73 hours'
FROM users u
WHERE u.id = t."userId" AND u.email = :'email';
\echo Письмам :email теперь 73 часа
SQL
}

cleanup() {
  db <<'SQL'
BEGIN;
DELETE FROM app_billing_webhook_events
WHERE "orderId" IN (SELECT id FROM app_purchase_orders WHERE "productId" LIKE 'cbuytest%')
  OR "purchaseId" IN (SELECT id FROM app_purchases WHERE "productId" LIKE 'cbuytest%');
DELETE FROM app_purchase_orders WHERE "productId" LIKE 'cbuytest%';
DELETE FROM app_purchases WHERE "productId" LIKE 'cbuytest%';
DELETE FROM app_transactions WHERE "subscriptionId" IN (SELECT id FROM app_subscriptions WHERE "productId" LIKE 'cbuytest%');
DELETE FROM app_subscriptions WHERE "productId" LIKE 'cbuytest%';
DELETE FROM app_products WHERE id LIKE 'cbuytest%';
DELETE FROM lms_training_plans WHERE id LIKE 'cbuytest%';
DELETE FROM users WHERE email LIKE '%@buy.example.com';
COMMIT;
\echo Тестовые данные удалены
SQL
}

fresh() {
  cleanup
  db <<'SQL'
BEGIN;
INSERT INTO lms_training_plans (id, "creatorId", status, name, "updatedAt")
SELECT 'cbuytest00000000000plan1', id, 'ACTIVE', 'Проверка покупки', now()
FROM users WHERE email = 'demo-coach@thedisciplineprogram.com';
INSERT INTO training_weeks (id, "planId", "startDate", "updatedAt")
SELECT 'cbuytest00000000000week' || shift, 'cbuytest00000000000plan1', date_trunc('week', now())::date + 7 * shift, now()
FROM generate_series(0, 1) AS shift;
INSERT INTO training_days (id, "weekId", "dayOfWeek", "updatedAt")
SELECT 'cbuytest0000000000day' || right(w.id, 1) || d.place, w.id, d.name::"DayOfWeek", now()
FROM training_weeks w,
  unnest(ARRAY['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']) WITH ORDINALITY AS d(name, place)
WHERE w.id LIKE 'cbuytest%';
INSERT INTO training_sessions (id, "dayId", "order", notes, "updatedAt")
SELECT 'cbuytest000000000sess' || right(id, 2), id, 0, '["Проверка покупки"]', now()
FROM training_days WHERE id LIKE 'cbuytest%';
INSERT INTO app_products (id, slug, title, description, "updatedAt")
VALUES ('cbuytest0000000000proda', 'buy-test', 'Проверка покупки', 'test', now());
INSERT INTO app_prices (id, "productId", "amountCents", currency)
VALUES ('cbuytest0000000000pricea', 'cbuytest0000000000proda', 100, 'UAH');
INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt")
VALUES ('cbuytest0000000000binda', 'cbuytest0000000000proda', 'cbuytest00000000000plan1', 'JOIN', now());
COMMIT;
\echo Готово: программа за 1 UAH на 4 недели, покупок нет
SQL
}

echo 'Команды готовы: fresh, start, took, status, fix, letter, st, run, pass, lost, refund, old_links, cleanup'
```
