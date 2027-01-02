# Step 2.1 — the hand-check kit of its three parts

One checklist for 2.1a, 2.1b and 2.1c, as the owner asked, then the commands it uses. It is walked on the branch of 2.1c, which holds all three, so it replaces `step-2.1a-hand-check.md`. The commands touch only the rows whose ids begin with `cbuytest`, what was bought by them, the accounts and the messages with an address at `buy.example.com`, on the local database; Ukrainian is added to its languages where it is missing.

---

## Проверка покупки без аккаунта: шаги 2.1a, 2.1b, 2.1c

Все три шага лежат друг на друге, поэтому проверяешь их за один проход на верхней ветке `claude/billing-address-help`. Модалки и страницы на сайте ещё нет, их делает 2.2, поэтому покупку вместо сайта начинает команда в терминале. Части 1–3 идут с локальным «банком» и локальным почтовым ящиком, наружу ничего не уходит. Часть 4 короткая, с тестовым режимом моно. Деньги не списываются нигде.

### Подготовка

В `apps/platform/.env.local` на время проверки (прежние значения сохрани, часть их нужна в части 4):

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

В `apps/admin/.env.local`:

```
NEXT_PUBLIC_PLATFORM_URL=http://localhost:4711
RESEND_BASE_URL=http://127.0.0.1:4715
RESEND_API_KEY=local
EMAIL_FROM=no-reply@example.com
```

В `apps/marketing/.env.local`:

```
RESEND_BASE_URL=http://127.0.0.1:4715
RESEND_API_KEY=local
EMAIL_FROM=no-reply@example.com
```

Все терминалы открывай в корне репозитория.

**Терминал 1**, подготовка, потом в нём остаётся «банк»:

```sh
git fetch && git switch claude/billing-address-help && git pull && pnpm install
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

**Терминал 4**, здесь пойдут все команды проверки. Открыл его заново: повтори эти две строки.

````sh
git show origin/main:initiatives/storefront-billing/step-2.1-hand-check.md | sed '1,/^```bash$/d;/^```$/d' > /tmp/check-2.1.sh
source /tmp/check-2.1.sh
````

Должно напечатать «Команды готовы». Потом `fresh`: создаст программу за 1 UAH на 4 недели и администратора `admin@buy.example.com` с паролем `demo-athlete-12345`, и напечатает, кто получит письма с сайта.

Админка и сайт понадобятся в части 3, до неё их не запускай.

- `start <адрес>` начинает покупку на украинском, как это сделает сайт, и печатает страницу оплаты. `start <адрес> en` начинает её на английском.
- После оплаты браузер уходит на `http://localhost:4710/purchase?secret=…` и пишет, что сайт не открылся. Так и должно быть: этой страницы ещё нет. Скопируй адрес из адресной строки целиком и набери `took '<адрес>'`, кавычки обязательны. Дальше команды говорят про эту покупку.
- `status` спрашивает то, что покажет страница после оплаты. `fix <адрес>` исправляет адрес, `letter` шлёт письмо ещё раз.
- `st` показывает заказы, аккаунты, оплаты и письма.
- Ссылки из писем и страницы платформы открывай в приватном окне, админку в обычном. Все приватные окна браузера делят один вход на всех, поэтому «новое приватное окно» значит: сначала закрой все прежние.
- `run` делает то, что Vercel на проде делает раз в час. `pass '61 minutes'` делает вид, что прошёл 61 минута. `over <адрес>` делает вид, что оплаченный период этого покупателя закончился.

### Часть 1. Покупка (2.1a)

1. **Новый человек платит.** Терминал: `start new@buy.example.com`, потом `st`: заказ `OPEN`, аккаунтов нет. Открой страницу оплаты, нажми «Pay», скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`, программа, сумма, до какого числа доступ, `hasPassword: false`. Потом `st`: заказ `PAID`, появился аккаунт с языком `uk`, оплата `PAID`.
2. **Письмо и вход.** Ящик: «Оплату отримано: Перевірка покупки» с кнопкой «Встановити пароль». Открой её ссылку в новом приватном окне: страница на украинском. Поставь пароль `buyer-12345678`. Ты вошёл, на сегодня и на завтра тренировка «Проверка покупки». Терминал: `fix other@buy.example.com`: `PASSWORD_SET`, у аккаунта с паролем покупатель сам адрес не меняет. Закрой приватное окно.
3. **Карта отклонена, человек ушёл.** Терминал: `start left@buy.example.com`. На странице нажми «Decline», скопируй адрес. Терминал: `took '<адрес>'`, `status`, через 11 секунд ещё раз `status`: `NOT_PAID` и всё, что нужно, чтобы модалка открылась заново уже заполненной. Потом `pass '61 minutes'`, `run`, `st`: заказ `CLOSED`, аккаунта `left@buy.example.com` нет.
4. **Ошибся в адресе.** Терминал: `start wrong@buy.example.com`, оплати, скопируй адрес, `took '<адрес>'`, `status`: `RECEIVED`, `fix right@buy.example.com`: `FIXED`. Ящик: сверху письмо на `right@buy.example.com`, его ссылка открывает страницу с паролем (пароль не ставь). Ссылка из предыдущего письма, на `wrong@buy.example.com`, открывает «Запрошення вже не діє». Терминал: `st`: аккаунт один, с новым адресом.
5. **Чужой адрес не забрать.** Терминал, та же покупка: `fix demo-athlete@thedisciplineprogram.com`: `WRITE_TO_US`, адрес занят. `st`: ничего не изменилось.
6. **Купил, а пароль не поставил.** Терминал: `start late@buy.example.com`, оплати, адрес копировать не нужно. Снова `start late@buy.example.com`: вместо второй оплаты `SET_PASSWORD`, в ящике ещё одно письмо. Терминал: `old_links late@buy.example.com`, письмам теперь 73 часа. Открой ссылку из верхнего письма: «Це посилання вже не діє» и кнопка «Надіслати новий лист». Нажми: в ящике новое письмо, его ссылка открывает страницу с паролем.
7. **Аккаунт уже есть.** Терминал: `start demo-athlete@thedisciplineprogram.com`: вместо страницы оплаты `SIGN_IN` и адрес на платформе. Открой его в новом приватном окне: обычный вход, на украинском. Войди как `demo-athlete@thedisciplineprogram.com` / `demo-athlete-12345`: сразу страница оплаты. Нажми «Pay», скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`, `hasPassword: true`. В том же окне открой адрес платформы ещё раз: второй оплаты нет, браузер уходит на `http://localhost:4710/storefront?…purchase=ALREADY_YOURS…`.
8. **Банк не сообщил об оплате.** Терминал: `lost`, `start lost@buy.example.com`, оплати, скопируй адрес, `took '<адрес>'`, `status`: `CHECKING`, через пару секунд ещё раз `status`: `RECEIVED`. Письмо в ящике.
9. **Вернули деньги.** Терминал: `refund`, `status`: `NOT_PAID`. `st`: у `lost@buy.example.com` доступ `EXPIRED`. `letter`: отказ `GONE`, писать не о чем.

Одно здесь не показать: человек, который ушёл со страницы оплаты, ничего не нажав. Моно закрывает такую страницу через час сам, а локальный «банк» этого не умеет, поэтому у него заказ останется `OPEN`. Аккаунта нет и тут, закрытие проверено тестами.

### Часть 2. Язык покупателя (2.1b)

10. **Страницы без входа.** Новое приватное окно, <http://localhost:4711/login>: всё на украинском. Набери любой email и пароль `wrong-12345678`, «Увійти»: «Неправильний email або пароль», и кнопка снова нажимается. Внизу переключи на English: та же страница на английском. Открой <http://localhost:4711/forgot-password> в этом же окне: тоже английский, выбор запомнился.
11. **Купил на английском.** Терминал: `start english@buy.example.com en`, оплати, адрес копировать не нужно. Ящик: «Payment received: Buy test», ссылка из письма открывает страницу на английском. То же письмо на `new@buy.example.com` ниже: украинский текст и украинское название программы.
12. **Забыл пароль.** В окне из пункта 10, где страница на английском, запроси новый пароль для `new@buy.example.com`. Ящик: письмо всё равно на украинском, «Встанови новий пароль», потому что он покупал на украинском. Его ссылка открывает украинскую страницу.
13. **Имя, которое кто-то ввёл.** Все покупки начинаются с именем «Олена». Письмо из пункта 12 начинается с «Привіт, Олена!»: пароль там уже стоит. Вернись на <http://localhost:4711/forgot-password> и запроси новый пароль для `late@buy.example.com`, где пароля ещё нет. Ящик: письмо начинается просто с «Привіт!», потому что имя мог набрать кто угодно.
14. **Подписка продлилась.** Терминал: `over new@buy.example.com`, `run`, `st`: у `new@buy.example.com` вторая оплата, доступ ещё на 4 недели. Ящик: «Підписку продовжено: Перевірка покупки».
15. **Пароля нет, второй раз не списываем.** Терминал: `over right@buy.example.com`, `run`, `st`: оплата по-прежнему одна, доступ `EXPIRED`. Ящик: «Підписку не продовжено: Перевірка покупки», в письме сказано, что денег не взяли, и кнопка ведёт на сайт.

### Часть 3. Помощь с адресом (2.1c)

Теперь запусти админку и сайт, каждый в своём терминале.

**Терминал 5**, админка (порт 4712):

```sh
pnpm --filter admin dev
```

**Терминал 6**, сайт (порт 4710):

```sh
pnpm --filter marketing dev
```

16. **Письмо Дену.** Открой <http://localhost:4710/contact>, заполни форму: имя любое, контакт `lost@buy.example.com`, текст в две строки. Отправь. Ящик: письмо главному тренеру (его адрес напечатал `fresh`) с именем, контактом и текстом, строки не слиплись. В админке, в Contacts, это сообщение тоже есть, как раньше.
17. **Покупатель ошибся в адресе, пароля ещё нет.** Открой <http://localhost:4712>, войди как `admin@buy.example.com` / `demo-athlete-12345`. Users, в поиске `late@`, карандаш. Поменяй Email на `later@buy.example.com`, «Save Changes»: «A letter went to later@buy.example.com». Ящик: «Новий email твого акаунта», в письме кнопка «Встановити пароль», она открывает страницу с паролем. А ссылка из верхнего письма «Оплату отримано» на `late@buy.example.com` теперь открывает «Запрошення вже не діє».
18. **Адрес занят.** Users, в поиске `later@`, карандаш. Поставь Email `new@buy.example.com`, «Save Changes»: под полем «Another account already uses this email», форма остаётся открытой, ничего не поменялось.
19. **Человек с паролем.** Новое приватное окно, <http://localhost:4711/login>: войди как `new@buy.example.com` / `buyer-12345678`. Теперь в админке: Users, в поиске `new@`, карандаш. Поставь Email `moved@buy.example.com`, «Save Changes». Ящик: письмо о новом адресе, без ссылки на пароль, с кнопкой «Увійти». Приватное окно обнови: его выбросило на вход. Старый адрес с паролем `buyer-12345678` не пускает, новый с тем же паролем пускает.
20. **Почта не приняла письмо.** Терминал: `no_mail`. Users, в поиске `later@`, карандаш. Поставь Email `latest@buy.example.com`, «Save Changes»: жёлтое сообщение, что адрес поменялся, а письмо не подтвердилось, и что делать. Users, в поиске `latest@`, карандаш, «Resend invite»: письмо в ящике.
21. **Приглашение как раньше.** Users, «Create User»: Email `invited@buy.example.com`, любое имя, роль Athlete, «Create User». Ящик: письмо на английском, как и было, и страница по ссылке на английском, внизу переключается на украинский.

### Часть 4. Тестовый режим моно

Верни в `apps/platform/.env.local` свой тестовый токен, `NEXT_PUBLIC_PLATFORM_URL` поставь адрес туннеля `https://mono-dev.thedisciplineprogram.com`, `MONOBANK_API_URL` удали. Остальное оставь, ящик пусть работает. Останови «банк», админку и сайт, перезапусти платформу, в терминале 1 запусти `task stack:tunnel`.

22. **Настоящая страница моно.** Терминал 4: `cleanup`, `fresh`, `start mono@buy.example.com`. Открой страницу, оплати тестовой картой, скопируй адрес. Терминал: `took '<адрес>'`, `status`: `RECEIVED`. Ящик: письмо, его ссылка ведёт на адрес туннеля и открывает страницу с паролем. Если вместо страницы оплаты пришла ошибка, пришли мне её: я не мог проверить, примет ли моно адрес возврата `localhost`. На проде там адрес сайта.

В конце: `cleanup` в терминале 4, останови всё и верни прежние `.env.local`.

---

## The commands

This block stays the last one in the file and the only one marked `bash`: the checklist cuts it out by that.

```bash
SITE=http://localhost:4710
PLATFORM=http://localhost:4711
SECRET=

db() { docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres -d tdp "$@"; }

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
  order '' '{"priceId":"cbuytest0000000000pricea","autoRenew":true,"name":"Олена","email":"'"$1"'","locale":"'"${2:-uk}"'"}'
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
SELECT email, password IS NOT NULL AS has_password, locale AS language FROM users WHERE email LIKE '%@buy.example.com' AND role = 'ATHLETE' ORDER BY "createdAt";
\echo ОПЛАТЫ
SELECT u.email, p.stage, p."amountCents" / 100 AS uah, s.status AS access, s."currentPeriodEnd"::date AS until FROM app_purchases p JOIN users u ON u.id = p."userId" LEFT JOIN app_subscriptions s ON s."userId" = p."userId" AND s."productId" = p."productId" WHERE p."productId" LIKE 'cbuytest%' ORDER BY p."createdAt";
\echo ПИСЬМА
SELECT u.email, e.kind, e.locale AS language, e.outcome FROM app_billing_emails e JOIN app_subscriptions s ON s.id = e."subscriptionId" JOIN users u ON u.id = s."userId" WHERE s."productId" LIKE 'cbuytest%' ORDER BY e."createdAt";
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

over() {
  db -v email="$1" <<'SQL'
BEGIN;
CREATE TEMP TABLE shift ON COMMIT DROP AS
SELECT s.id, s."userId", s."productId", s."currentPeriodEnd" - now() + interval '1 minute' AS gap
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
SELECT CASE count(*) WHEN 0 THEN 'Покупки с этим адресом нет' ELSE 'Оплаченный период закончился минуту назад' END FROM shift;
COMMIT;
SQL
}

no_mail() { curl -sS -X POST http://127.0.0.1:4715/stub/next-email -d '{"status":500}' > /dev/null && echo 'Следующее письмо почта не примет'; }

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
DELETE FROM marketing_locales WHERE code = 'uk' AND name = 'Проверка покупки';
DELETE FROM marketing_contact_submissions WHERE contact LIKE '%@buy.example.com';
DELETE FROM lms_training_plans WHERE id LIKE 'cbuytest%';
DELETE FROM app_user_invite_tokens t USING users u
WHERE u.email LIKE '%@buy.example.com' AND u.id IN (t."userId", t."createdByAdminId");
DELETE FROM users WHERE email LIKE '%@buy.example.com';
COMMIT;
\echo Тестовые данные удалены
SQL
}

fresh() {
  cleanup && db <<'SQL'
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
VALUES ('cbuytest0000000000proda', 'buy-test', 'Buy test', 'test', now());
INSERT INTO marketing_locales (code, name, "isEnabled", "updatedAt")
VALUES ('uk', 'Проверка покупки', true, now()) ON CONFLICT (code) DO NOTHING;
INSERT INTO app_product_translations (id, "productId", locale, title, description, "featureList", "isActive", "updatedAt")
VALUES ('cbuytest00000000000title', 'cbuytest0000000000proda', 'uk', 'Перевірка покупки', 'test', '[]', true, now());
INSERT INTO app_prices (id, "productId", "amountCents", currency)
VALUES ('cbuytest0000000000pricea', 'cbuytest0000000000proda', 100, 'UAH');
INSERT INTO app_product_plans (id, "productId", "planId", delivery, "updatedAt")
VALUES ('cbuytest0000000000binda', 'cbuytest0000000000proda', 'cbuytest00000000000plan1', 'JOIN', now());
INSERT INTO users (id, email, name, role, password, "updatedAt")
SELECT 'cbuytest0000000000admin1', 'admin@buy.example.com', 'Проверяющий', 'ADMIN', password, now()
FROM users WHERE email = 'demo-athlete@thedisciplineprogram.com';
INSERT INTO users (id, email, name, role, "updatedAt")
SELECT 'cbuytest0000000000coach1', 'head@buy.example.com', 'Главный тренер', 'HEAD_COACH', now()
WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'HEAD_COACH');
COMMIT;
\echo Готово: программа за 1 UAH на 4 недели, покупок нет
\pset tuples_only on
SELECT 'Письма с сайта получит ' || email FROM users WHERE role = 'HEAD_COACH';
SELECT 'Украинский в локальной базе выключен, в украинских письмах останется название Buy test' FROM marketing_locales WHERE code = 'uk' AND NOT "isEnabled";
SQL
}

echo 'Команды готовы: fresh, start, took, status, fix, letter, st, run, pass, over, lost, refund, no_mail, old_links, cleanup'
```
