import { type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { startAndWait } from "../../test/lock-queue";
import { holdAthleteLock } from "../../test/lock-waiters";
import { cleanupOrderFixtures, listLiveLinksOf } from "../../test/order-fixtures";
import { queueBehind } from "../../test/order-flows";
import { keysSentBy } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  hasPassword,
  holdRowOfAccount,
  openPasswordDoor,
  PASSWORD_DOORS,
} from "../../test/password-doors";
import {
  addSubscription,
  createNewcomer,
  ENDS_AT,
  listReminderKeys,
  REMINDED_AT,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

import { remindOfEnds } from "./upcoming-ends";

const TWO_DAYS_BEFORE = after(ENDS_AT, -2 * MS_PER_DAY);
const RACE_MS = 60_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const ENDS: [name: string, prepare: (stand: PurchaseStand) => Promise<unknown>][] = [
  ["one period", async () => undefined],
  ["two periods", (stand) => addSubscription(ids, stand, after(ENDS_AT, MS_PER_HOUR))],
];

describe("two runs at once over a buyer without a password", () => {
  it.each(ENDS)(
    "owe one reminder, send one letter and leave one link: %s",
    async (_name, prepare) => {
      const { stand, subscription } = await createNewcomer(ids);
      const mail = createFakeEmail();
      const eventKey = reminderKeyOf(subscription.id, ENDS_AT);

      await prepare(stand);
      stand.clock.set(TWO_DAYS_BEFORE);

      const held = await holdAthleteLock(stand.buyer.id);
      const runs = await queueBehind(held, [() => runOf(stand, mail), () => runOf(stand, mail)]);

      expect(await listReminderKeys(stand.buyer.id)).toEqual([eventKey]);
      expect(keysSentBy(mail)).toEqual([eventKey]);
      expect(await listLiveLinksOf(stand.buyer.id)).toHaveLength(1);
      expect(
        runs.map((run) => (run.status === "fulfilled" ? run.value.reminders : run.reason)).sort(),
      ).toEqual([0, 1]);
      expect(observers.reports).toEqual([]);
    },
    RACE_MS,
  );
});

describe("a password that is being set when the run reaches the links", () => {
  it.each(PASSWORD_DOORS)(
    "is waited for, and nothing is owed: by %s",
    async (door) => {
      const { stand } = await createNewcomer(ids);
      const { id: userId } = stand.buyer;
      const setPassword = await openPasswordDoor(door, userId);
      const held = await holdRowOfAccount(userId);
      const setting = await startAndWait(setPassword);
      const reminding = await startAndWait(() => remindOfEnds(REMINDED_AT));
      const hasWaited = !reminding.isOver();

      await held.commit();
      await Promise.all([setting.settled, reminding.settled]);

      expect(hasWaited, "the run waits for the password").toBe(true);
      expect(await reminding.end()).toEqual({ kind: "answered", answer: 0 });
      expect(await setting.end()).toMatchObject({ kind: "answered" });
      expect(await hasPassword(userId)).toBe(true);
      expect(await listOwedKinds(userId)).toEqual([]);
      expect(await listLiveLinksOf(userId)).toEqual([]);
      expect(observers.reports).toEqual([]);
    },
    RACE_MS,
  );
});

const CHANGES: [name: string, data: Prisma.SubscriptionUpdateInput][] = [
  ["a cancel", { status: "CANCELED", canceledAt: REMINDED_AT, cardToken: null }],
  ["the end of the renewal", { autoRenew: false, cardToken: null }],
];

describe("a subscription that changes while the run waits for its athlete", () => {
  it.each(CHANGES)(
    "gets no reminder: %s",
    async (_name, data) => {
      const { stand, subscription } = await createNewcomer(ids);
      const held = await holdAthleteLock(stand.buyer.id);
      const reminding = await startAndWait(() => remindOfEnds(REMINDED_AT));
      const hasWaited = !reminding.isOver();

      await cleanupRaw.subscription.update({ where: { id: subscription.id }, data });
      await held.commit();

      expect(hasWaited, "the run waits for the athlete").toBe(true);
      expect(await reminding.end()).toMatchObject({ kind: "answered" });
      expect(await listReminderKeys(stand.buyer.id)).toEqual([]);
      expect(await listLiveLinksOf(stand.buyer.id)).toEqual([]);
    },
    RACE_MS,
  );
});
