import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runRetentionSweep } from "../../services/retention/run-retention-sweep";
import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { payCharges, readRow } from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createLink,
  createOrderStandWithoutPassword,
  fourWeeksAfter,
  LINK_LIFE_MS,
  listLinksOf,
  listLiveLinksOf,
  setPassword,
  useUpLetters,
} from "../../test/order-fixtures";
import { buyAsAthlete, linkIn, requestOf, sendLetters } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  atInstant,
  createNewcomer,
  ENDS_AT,
  inviteByCoach,
  listReminders,
  ordersOf,
  receiveReminder,
  REMINDED_AT,
  REMINDER,
} from "../../test/password-reminder-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { runAt } from "../../test/upcoming-end-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const NEW_PASSWORD = "a new password 27";
const GONE = { statusCode: 410, code: "GONE" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const validateAt = (now: Date, plainToken: string) =>
  atInstant(now, () => iamInviteTokenApi.validate(plainToken));

describe("the link of the reminder", () => {
  it("is the one living link of the account, and the links before it are dead", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock } = stand;
    const coach = await createInvitingCoach(ids);

    await buyAsAthlete(stand, { periodCount: 4, periodUnit: "DAY", autoRenew: true });

    const [payment] = await sendLetters(stand, createFakeEmail());
    const ofPayment = linkIn({ text: payment?.email.text ?? "" });

    await createLink(buyer.id, { createdAt: clock.now(), createdByAdminId: coach.id });

    const remindedAt = after(clock.now(), MS_PER_DAY);
    const ofReminder = await receiveReminder(stand, remindedAt);

    expect(await listLiveLinksOf(buyer.id)).toMatchObject([
      {
        createdByAdminId: null,
        createdAt: remindedAt,
        expiresAt: after(remindedAt, LINK_LIFE_MS),
      },
    ]);
    expect(await validateAt(remindedAt, ofReminder)).toMatchObject({ email: buyer.email });
    await expect(validateAt(remindedAt, ofPayment)).rejects.toMatchObject(GONE);
  });

  it("sets the password, and the subscription renews on its day", async () => {
    const { stand } = await createNewcomer(ids);
    const { buyer } = stand;

    payCharges(stand);

    const plainToken = await receiveReminder(stand);

    expect(await validateAt(REMINDED_AT, plainToken)).toMatchObject({ email: buyer.email });
    await atInstant(REMINDED_AT, () =>
      iamInviteTokenApi.consume(plainToken, { password: NEW_PASSWORD }),
    );

    const { charges } = await runAt(stand, ENDS_AT);

    expect(charges).toMatchObject({ done: 1, paid: 1 });
    expect((await listOwedKinds(buyer.id)).sort()).toEqual([REMINDER, "RENEWED"]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodEnd: fourWeeksAfter(ENDS_AT),
    });
  });

  it("stands in no table and in no line of the log, and neither does the address", async () => {
    const logged = watchAllLogged();
    const { stand } = await createNewcomer(ids);
    const { buyer } = stand;
    const mail = createFakeEmail();

    mail.answerNext(failedWith(500, "internal_server_error"));

    const plainToken = await receiveReminder(stand, REMINDED_AT, mail);

    await runAt(stand, after(REMINDED_AT, MS_PER_HOUR), mail);

    expect(await listReminders(buyer.id)).toMatchObject([{ outcome: "SENT" }]);
    expect(logged.leaksOf(plainToken, buyer.email)).toEqual([]);
    expect(
      textOf([
        await listEmailsOf(buyer.id),
        await listLinksOf(buyer.id),
        await cleanupRaw.subscription.findMany({ where: { userId: buyer.id } }),
        await cleanupRaw.user.findMany({ where: { id: buyer.id } }),
      ]),
    ).not.toContain(plainToken);
  });
});

const DEAD: [name: string, kill: (stand: PurchaseStand) => Promise<void>][] = [
  ["it is over", async ({ clock }) => clock.advance(LINK_LIFE_MS)],
  [
    "a later one replaced it",
    async (stand) => {
      stand.clock.advance(MS_PER_HOUR);
      await inviteByCoach(ids, stand);
    },
  ],
];

describe("a dead link of the reminder", () => {
  it.each(DEAD)("brings a new letter with a link that works: %s", async (_name, kill) => {
    const { stand, purchase } = await createNewcomer(ids);
    const plainToken = await receiveReminder(stand);

    await kill(stand);

    const now = stand.clock.now();

    expect(await atInstant(now, () => iamInviteTokenApi.canAskForLetter(plainToken))).toBe(true);

    await atInstant(now, () => ordersOf(stand).sendLetterByLink(plainToken));

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters).toMatchObject([
      {
        to: { email: stand.buyer.email },
        idempotencyKey: expect.stringContaining(`active:${purchase.id}:again:`),
      },
    ]);
    expect(await validateAt(now, linkIn({ text: letters[0]?.email.text ?? "" }))).toMatchObject({
      email: stand.buyer.email,
    });
  });

  it("is kept by the nightly sweep while there is no password, and goes once there is one", async () => {
    const { stand } = await createNewcomer(ids);
    const { id: userId } = stand.buyer;
    const aMonthLater = after(ENDS_AT, 31 * MS_PER_DAY);

    await receiveReminder(stand);

    const links = await listLinksOf(userId);

    await atInstant(aMonthLater, () => runRetentionSweep());

    expect(links).toHaveLength(1);
    expect(await listLinksOf(userId)).toEqual(links);

    await setPassword(userId);
    await atInstant(aMonthLater, () => runRetentionSweep());

    expect(await listLinksOf(userId)).toEqual([]);
  });
});

const receiveAfterLinks = async (hoursAgo: number[]) => {
  const { stand } = await createNewcomer(ids);
  const tokens: string[] = [];

  for (const hours of hoursAgo) {
    const createdAt = after(REMINDED_AT, -hours * MS_PER_HOUR);

    tokens.push((await createLink(stand.buyer.id, { createdAt })).plainToken);
  }

  await receiveReminder(stand);

  const [deadToken = ""] = tokens;

  return {
    stand,
    askByLink: () => atInstant(REMINDED_AT, () => ordersOf(stand).sendLetterByLink(deadToken)),
  };
};

describe("the reminder and the three letters of a day", () => {
  it("comes after three letters that he asked for himself", async () => {
    const { stand } = await createNewcomer(ids);

    await useUpLetters(stand.buyer.id, REMINDED_AT);
    await receiveReminder(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual([REMINDER]);
    expect(await listLinksOf(stand.buyer.id)).toHaveLength(4);
  });

  it("takes the last place after two, and the next letter is refused", async () => {
    const { stand, askByLink } = await receiveAfterLinks([2, 1]);

    expect(await outcomeOf(askByLink())).toMatchObject({
      kind: "refused",
      statusCode: 429,
      code: "TOO_MANY_REQUESTS",
    });
    expect(await listOwedKinds(stand.buyer.id)).toEqual([REMINDER]);
  });

  it("leaves the last place after one to a letter asked for, and none to a start", async () => {
    const { stand, askByLink } = await receiveAfterLinks([1]);
    const { buyer } = stand;

    expect(
      await atInstant(REMINDED_AT, () =>
        ordersOf(stand).start(requestOf(stand, { email: buyer.email })),
      ),
    ).toEqual({ outcome: "SET_PASSWORD" });
    expect(await listOwedKinds(buyer.id)).toEqual([REMINDER]);

    await askByLink();

    expect((await listOwedKinds(buyer.id)).sort()).toEqual(["ACTIVE", REMINDER]);
  });
});
