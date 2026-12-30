# Step 1.4 — the hand-check kit

The checklist as the owner gets it, then the commands it uses. The commands touch only rows whose ids begin with `cwalltest`, on the local database.

---

## Проверка закрытой программы в iOS-приложении

Ветка `claude/project-thread-jnuw94`. Приложение настоящее, открывается в браузере через Appetize и ходит через туннель в твою локальную базу. Прод не участвует, денег и писем нет.

### Подготовка

В `apps/platform/.env.local` база должна быть локальная, и нужна строка `MOBILE_SHIM_JWT_SECRET`, любая от 32 символов. Если её нет: `openssl rand -base64 32`. `NEXT_PUBLIC_PLATFORM_URL` поставь `http://localhost:4711`.

Все терминалы открывай в корне репозитория.

**Терминал 1**, подготовка, потом в нём остаётся платформа:

```sh
git fetch && git switch claude/project-thread-jnuw94 && git pull && pnpm install
task stack:up && task stack:migrate && task stack:demo
pnpm --filter platform dev
```

**Терминал 2**, туннель:

```sh
task stack:tunnel
```

**Терминал 3**, здесь пойдут все команды проверки. Открыл его заново: повтори эти две строки.

````sh
git show origin/main:initiatives/storefront-billing/step-1.4-hand-check.md | sed '1,/^```bash$/d;/^```$/d' > /tmp/check-1.4.sh
source /tmp/check-1.4.sh
````

Должно напечатать «Команды готовы».

- `look` спрашивает сервер так же, как приложение, и печатает ответ на вчера, сегодня и завтра.
- `st` показывает, что сейчас записано в базе.
- `paid`, `grace`, `closed`, `paused`, `removed`, `two` ставят атлета в это состояние, каждая сама убирает предыдущее. `cleanup` возвращает всё как было.

**Приложение.** Войди в Appetize, открой <https://appetize.io/app/pbyf27bzwidoccs2nooylpshti> и в приложении войди как `demo-athlete@thedisciplineprogram.com` / `demo-athlete-12345`. Спросит про уведомления: ответь что угодно.

Открытый экран сам не обновляется. После каждой команды листни день вперёд и назад: листание и есть обновление. Каждый четвёртый день отдых, на нём вместо тренировки «Today is the rest day».

Приложение не открылось или туннель не поднялся: каждый пункт можно пройти командой `look`, она печатает то же самое.

### Проверка

1. **Как сейчас.** Приложение: тренировки на вчера, сегодня и завтра. Терминал: `look`, то же самое.
2. **Оплачено.** Терминал: `paid`. Приложение, листни день: тренировки, ничего не изменилось.
3. **Карта отказала, идут 48 часов.** Терминал: `grace`. Приложение, листни день: тренировки на месте.
4. **Льгота кончилась.** Терминал: `closed`. Приложение, листни день: «Subscription inactive» и «Program access is paused.» на вчера, сегодня, завтра и на дне отдыха.
5. **Остальное приложение живое.** В том же состоянии открой вкладку User: профиль на месте. Выйди и войди снова: вход работает, на программе тот же текст.
6. **Сайт знает причину.** В браузере войди на <http://localhost:4711/login> тем же атлетом и вставь в консоль `await (await fetch("/api/platform/athlete/subscriptions")).json()`. У подписки «Wall test» `closedReason: "PAYMENT_FAILED"` и один id в `enrolledPlanIds`. Экраны сайта пока прежние, кнопка появится в 2.3.
7. **Оплатил снова.** Терминал: `paid`. Приложение, листни день: тренировки вернулись.
8. **Тренер поставил на паузу.** Терминал: `paused`. Приложение, листни день: «There is no program for today».
9. **Подписка закрылась, потом тренер убрал атлета.** Терминал: `removed`. Приложение, листни день: «There is no program for today», а не тренировки. Это та самая дыра из твоего ответа.
10. **Две программы, одна закрыта.** Терминал: `two`. Приложение, листни день: сегодня и завтра тренировка второй программы с блоком «SECOND PROGRAM», вчера «There is no program for today».

В конце: `cleanup` в терминале 3, листни день: снова тренировки. Останови всё и верни прежний `.env.local`.

---

## The commands

This block stays the last one in the file and the only one marked `bash`: the checklist cuts it out by that.

```bash
db() { docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres -d tdp "$@"; }

look() {
  node --input-type=module <<'JS'
const base = "http://localhost:4711/api/v1";
const signin = await fetch(`${base}/auth/signin`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    username: "demo-athlete@thedisciplineprogram.com",
    password: "demo-athlete-12345",
  }),
});
if (signin.status !== 200) {
  console.log(`Вход не прошёл: ${signin.status}`);
  process.exit(1);
}
const { userId, accessToken } = await signin.json();
for (const [name, shift] of [["вчера", -1], ["сегодня", 0], ["завтра", 1]]) {
  const date = new Date(Date.now() + shift * 86_400_000).toISOString().slice(0, 10);
  const answer = await fetch(`${base}/program?userId=${userId}&scheduledDate=${date}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const body = answer.status === 200 ? await answer.json() : null;
  const blocks = body?.dailyProgram?.dayTrainings.flatMap((training) => training.blocks) ?? [];
  const text =
    body === null
      ? "There is no program for today"
      : body.isRestDay
        ? "Today is the rest day"
        : blocks.map((block) => block.name).join(", ");
  console.log(`${name} ${date} ${answer.status} ${text}`);
}
JS
}

st() {
  db <<'SQL'
\echo ПОДПИСКА
SELECT status, "autoRenew" AS renews, "currentPeriodEnd"::timestamp(0) AS period_end, "graceEndsAt"::timestamp(0) AS grace_ends FROM app_subscriptions WHERE id LIKE 'cwalltest%';
\echo ПРОГРАММЫ АТЛЕТА
SELECT p.name, e.status, e."deletedAt"::timestamp(0) AS removed, e."subscriptionId" IS NOT NULL AS by_subscription FROM lms_plan_enrollments e JOIN lms_training_plans p ON p.id = e."planId" WHERE e.id LIKE 'cwalltest%' ORDER BY e.id;
SQL
}

cleanup() {
  db <<'SQL'
BEGIN;
DELETE FROM lms_plan_enrollments WHERE id LIKE 'cwalltest%';
DELETE FROM app_subscriptions WHERE id LIKE 'cwalltest%';
DELETE FROM app_products WHERE id LIKE 'cwalltest%';
DELETE FROM lms_training_plans WHERE id LIKE 'cwalltest%';
COMMIT;
\echo Тестовые записи удалены
SQL
}

enrolled() {
  cleanup > /dev/null && db -v sub="$1" -v period="$2" -v grace="$3" -v enrollment="$4" <<'SQL'
BEGIN;
INSERT INTO app_products (id, slug, title, description, "isActive", "updatedAt")
VALUES ('cwalltest0000000000prod1', 'wall-test', 'Wall test', 'test', false, now());
INSERT INTO app_subscriptions (id, "userId", "productId", provider, status, "autoRenew", "currentPeriodStart", "currentPeriodEnd", "graceEndsAt", "updatedAt")
SELECT 'cwalltest000000000000sub1', u.id, 'cwalltest0000000000prod1', 'MANUAL', :'sub', true,
  date_trunc('milliseconds', now()) + :'period'::interval - interval '28 days',
  date_trunc('milliseconds', now()) + :'period'::interval,
  date_trunc('milliseconds', now()) + NULLIF(:'grace', '')::interval, now()
FROM users u WHERE u.email = 'demo-athlete@thedisciplineprogram.com';
INSERT INTO lms_plan_enrollments (id, "planId", "athleteId", "enrolledById", "boardedAt", status, "subscriptionId", "deletedAt", "updatedAt")
SELECT 'cwalltest0000000000enrol1', l."planId", l."athleteId", p."creatorId", current_date, :'enrollment', 'cwalltest000000000000sub1',
  CASE WHEN :'enrollment' = 'REMOVED' THEN now() END, now()
FROM app_mobile_publish_links l JOIN lms_training_plans p ON p.id = l."planId"
WHERE l.channel = 'INDIVIDUAL' AND l."legacyUserId" = 990001 AND l."planId" NOT LIKE 'cwalltest%';
COMMIT;
SQL
}

paid() { enrolled ACTIVE '28 days' '' ACTIVE && echo 'Подписка открыта' && st; }

grace() { enrolled PAST_DUE '-1 hour' '47 hours' ACTIVE && echo 'Карта отказала час назад, льгота идёт' && st; }

closed() { enrolled PAST_DUE '-3 days' '-1 day' ACTIVE && echo 'Льгота кончилась вчера' && st; }

paused() { enrolled ACTIVE '28 days' '' PAUSED && echo 'Подписка открыта, тренер поставил на паузу' && st; }

removed() { enrolled PAST_DUE '-3 days' '-1 day' REMOVED && echo 'Льгота кончилась, тренер убрал атлета' && st; }

two() {
  enrolled PAST_DUE '-3 days' '-1 day' ACTIVE && db <<'SQL' && echo 'Первая программа закрыта, вторая от тренера' && st
BEGIN;
INSERT INTO lms_training_plans (id, "creatorId", status, name, "updatedAt")
SELECT 'cwalltest0000000000plan2', id, 'ACTIVE', 'Wall test: second', now()
FROM users WHERE email = 'demo-coach@thedisciplineprogram.com';
INSERT INTO app_mobile_publish_links (id, "connectionId", "planId", channel, "legacyUserId", "athleteId", "updatedAt")
SELECT 'cwalltest0000000000link2', "connectionId", 'cwalltest0000000000plan2', 'INDIVIDUAL', 990001, "athleteId", now()
FROM app_mobile_publish_links WHERE channel = 'INDIVIDUAL' AND "legacyUserId" = 990001 AND "planId" NOT LIKE 'cwalltest%';
INSERT INTO app_mobile_published_days (id, "linkId", "scheduledDate", "contentHash", "isRestDay", "dailyProgram", "updatedAt")
SELECT 'cwalltest000000000000day' || shift, 'cwalltest0000000000link2', current_date + shift, 'wall-test', false,
  '{"dayTrainings":[{"trainingNumber":1,"blocks":[{"name":"SECOND PROGRAM","exercises":["5 rounds: 10 burpees"]}]}]}', now()
FROM generate_series(0, 1) AS shift;
INSERT INTO lms_plan_enrollments (id, "planId", "athleteId", "enrolledById", "boardedAt", "updatedAt")
SELECT 'cwalltest0000000000enrol2', l."planId", l."athleteId", p."creatorId", current_date, now()
FROM app_mobile_publish_links l JOIN lms_training_plans p ON p.id = l."planId"
WHERE l.id = 'cwalltest0000000000link2';
COMMIT;
SQL
}

echo 'Команды готовы: look, st, paid, grace, closed, paused, removed, two, cleanup'
```
