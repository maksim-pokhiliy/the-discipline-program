import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { untilBlockedOrSettled } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { createSubscriberWithoutPassword, takePasswordAway } from "../../test/no-password-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  hasPassword,
  holdRowOfAccount,
  openPasswordDoor,
  PASSWORD_DOORS,
  type SetPassword,
} from "../../test/password-doors";
import { type PurchaseStand } from "../../test/purchase-stand";
import { NEXT_PERIOD_END, PERIOD_END } from "../../test/renewal-fixtures";

const LINE = "billing.renewal.no_password";
const RACE_MS = 60_000;
const RACERS = 8;
const STEP_MS = 40;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createDue = async (): Promise<PurchaseStand> => {
  const { stand } = await createSubscriberWithoutPassword(ids);

  payCharges(stand);

  return stand;
};

const endOf = async (stand: PurchaseStand) => {
  const { status, autoRenew, currentPeriodEnd } = await readRow(stand);

  return {
    charges: (await listRenewals(stand)).map(({ stage }) => stage),
    payments: (await listRenewalPayments(stand)).length,
    letters: await listOwedKinds(stand.buyer.id),
    status,
    autoRenew,
    currentPeriodEnd,
  };
};

const CHARGED = {
  charges: ["PAID"],
  payments: 1,
  letters: ["RENEWED"],
  status: "ACTIVE",
  autoRenew: true,
  currentPeriodEnd: NEXT_PERIOD_END,
};

const STOPPED = {
  charges: [],
  payments: 0,
  letters: ["NO_PASSWORD"],
  status: "EXPIRED",
  autoRenew: false,
  currentPeriodEnd: PERIOD_END,
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a password that is set while the run stands before the renewal", () => {
  it.each(PASSWORD_DOORS)(
    "ends in the charge alone when it was set before the account was read: by %s",
    async (door) => {
      const stand = await createDue();
      const setPassword = await openPasswordDoor(door, stand.buyer.id);
      const held = await holdAthleteLock(stand.buyer.id);
      const running = runOf(stand);

      try {
        await untilAllWait([running], "pg_advisory_xact_lock");
        await setPassword();
      } finally {
        await held.commit();
        await Promise.allSettled([running]);
      }

      expect(await endOf(stand)).toEqual(CHARGED);
      expect(countCharges(stand)).toBe(1);
      expect(observers.linesOf(LINE)).toEqual([]);
    },
    RACE_MS,
  );

  it.each(PASSWORD_DOORS)(
    "ends in the stop alone when it was set after the account was read: by %s",
    async (door) => {
      const stand = await createDue();
      const setPassword = await openPasswordDoor(door, stand.buyer.id);
      const held = await holdRowOfAccount(stand.buyer.id);
      const setting = setPassword();

      try {
        expect(await untilBlockedOrSettled("users", setting)).toBe("blocked");
        await runOf(stand);
      } finally {
        await held.commit();
        await Promise.allSettled([setting]);
      }

      await setting;
      await runOf(stand);

      expect(await endOf(stand)).toEqual(STOPPED);
      expect(stand.payment.calls).toEqual([]);
      expect(await hasPassword(stand.buyer.id)).toBe(true);
    },
    RACE_MS,
  );

  it(
    "ends in the stop for the one without it, in the charge for the one who has it, and in one of the two for those who set it meanwhile",
    async () => {
      const first = await createDue();
      const early = await createNeighbour(ids, first);
      const racers: { stand: PurchaseStand; setPassword: SetPassword }[] = [];

      for (let place = 0; place < RACERS; place++) {
        const stand = await createNeighbour(ids, first);
        const door = PASSWORD_DOORS[place % PASSWORD_DOORS.length] ?? "a reset";

        await takePasswordAway(stand.buyer.id);
        racers.push({ stand, setPassword: await openPasswordDoor(door, stand.buyer.id) });
      }

      const [settings] = await Promise.all([
        Promise.allSettled(
          racers.map(async ({ setPassword }, place) => {
            await pause((RACERS - place) * STEP_MS);
            await setPassword();
          }),
        ),
        runOf(first),
      ]);

      expect(await endOf(first)).toEqual(STOPPED);
      expect(await endOf(early)).toEqual(CHARGED);

      const ends = await Promise.all(racers.map(({ stand }) => endOf(stand)));
      const charged = ends.filter(({ charges }) => charges.length > 0);

      expect(settings.map(({ status }) => status)).toEqual(racers.map(() => "fulfilled"));
      expect(ends).toEqual(ends.map(({ charges }) => (charges.length > 0 ? CHARGED : STOPPED)));
      expect(countCharges(first)).toBe(charged.length + 1);
      expect(observers.linesOf(LINE)).toHaveLength(RACERS - charged.length + 1);
    },
    RACE_MS,
  );
});

describe("two runs at once over a renewal without a password", () => {
  it(
    "stop it once, send one letter and ask the bank for nothing",
    async () => {
      const stand = await createDue();
      const mail = createFakeEmail();
      const held = await holdAthleteLock(stand.buyer.id);
      const running = [runOf(stand, mail), runOf(stand, mail)];

      try {
        await untilAllWait(running, "pg_advisory_xact_lock");
      } finally {
        await held.commit();
        await Promise.allSettled(running);
      }

      await Promise.all(running);

      expect(await endOf(stand)).toEqual(STOPPED);
      expect(stand.payment.calls).toEqual([]);
      expect(mail.sent.map(({ to }) => to.email)).toEqual([stand.buyer.email]);
      expect(observers.linesOf(LINE)).toHaveLength(1);
      expect(observers.reports).toEqual([]);
    },
    RACE_MS,
  );
});
