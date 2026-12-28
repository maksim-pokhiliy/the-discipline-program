import { type Subscription } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  CONFIGURATION_REFUSALS,
  countCharges,
  createNeighbour,
  errorEventsOf,
  failCharges,
  failReads,
  failStatements,
  listRenewals,
  OUTAGES,
  payCharges,
  readRow,
  runOf,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const NOT_AVAILABLE = "billing.run.provider_unavailable";
const REFUSED = "billing.run.provider_refused";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type DueRow = { stand: PurchaseStand; before: Subscription };

const createDueRow = async (stand: PurchaseStand, minutesAgo: number): Promise<DueRow> => {
  const due = await createNeighbour(ids, stand, {
    endsAt: after(PURCHASE_NOW, -minutesAgo * MS_PER_MINUTE),
  });

  return { stand: due, before: await readRow(due) };
};

const createWorld = async () => {
  const stand = await createPurchaseStand(ids);
  const ended = await createNeighbour(ids, stand, {
    subscription: { autoRenew: false, cardToken: null },
  });

  return { stand, ended, due: [await createDueRow(stand, 3), await createDueRow(stand, 2)] };
};

const openExpiredPage = async (stand: PurchaseStand): Promise<void> => {
  await createInvoicedPurchase(stand, {
    createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
    expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  });
};

const expectNobodyInTheGrace = async (due: DueRow[], ended: PurchaseStand): Promise<void> => {
  for (const { stand, before } of due) {
    expect(withoutPause(await readRow(stand))).toEqual(withoutPause(before));
  }

  expect(await readRow(ended)).toMatchObject({ status: "EXPIRED", endedAt: PURCHASE_NOW });
};

const listAllRenewals = async (due: DueRow[]) =>
  (await Promise.all(due.map(({ stand }) => listRenewals(stand)))).flat();

describe("a run that meets an outage in a charge", () => {
  it.each([...OUTAGES, UNREADABLE_ANSWER])(
    "makes no further charge, opens no grace and says so once after %s",
    async (_name, toError) => {
      const { stand, ended, due } = await createWorld();

      failCharges(stand, await toError());

      const { charges } = await runOf(stand);

      expect(charges).toMatchObject({ paid: 0, declined: 0, unanswered: 1 });
      expect(charges.stoppedBy).not.toBeNull();
      expect(countCharges(stand)).toBe(1);
      expect(await listAllRenewals(due)).toMatchObject([{ stage: "CLAIMED" }]);
      await expectNobodyInTheGrace(due, ended);
      expect(errorEventsOf(observers)).toEqual([NOT_AVAILABLE]);
    },
  );
});

describe("a run that meets an outage in its questions", () => {
  it.each(OUTAGES)("charges nobody and says so once after %s", async (_name, toError) => {
    const { stand, ended, due } = await createWorld();

    await openExpiredPage(stand);
    payCharges(stand);
    failReads(stand, await toError());

    expect(await runOf(stand)).toMatchObject({
      questions: { stoppedBy: "OUTAGE" },
      charges: { paid: 0, declined: 0, unanswered: 0 },
    });
    expect(countCharges(stand)).toBe(0);
    expect(await listAllRenewals(due)).toEqual([]);
    await expectNobodyInTheGrace(due, ended);
    expect(errorEventsOf(observers)).toEqual([NOT_AVAILABLE]);
  });

  it.each(OUTAGES)("says so once when everything it asks meets %s", async (_name, toError) => {
    const { stand, ended, due } = await createWorld();
    const error = await toError();

    await openExpiredPage(stand);
    await createNeighbour(ids, stand, { form: "running" });
    failReads(stand, error);
    failStatements(stand, error);
    failCharges(stand, error);

    expect(await runOf(stand)).toMatchObject({ questions: { stoppedBy: "OUTAGE" } });
    await expectNobodyInTheGrace(due, ended);
    expect(errorEventsOf(observers)).toEqual([NOT_AVAILABLE]);
  });
});

describe("a run whose token Monobank refuses", () => {
  it.each(CONFIGURATION_REFUSALS)(
    "closes one record at most and opens no grace after %s in a charge",
    async (_name, toError) => {
      const { stand, ended, due } = await createWorld();

      failCharges(stand, await toError());

      expect((await runOf(stand)).charges).toMatchObject({
        paid: 0,
        declined: 0,
        stoppedBy: "REFUSED",
      });
      expect(countCharges(stand)).toBe(1);
      expect(await listAllRenewals(due)).toMatchObject([{ stage: "CLOSED" }]);
      await expectNobodyInTheGrace(due, ended);
      expect(observers.linesOf(REFUSED)).toHaveLength(1);
    },
  );

  it.each(CONFIGURATION_REFUSALS)(
    "charges nobody and says so once after %s in its questions",
    async (_name, toError) => {
      const { stand, ended, due } = await createWorld();

      await openExpiredPage(stand);
      payCharges(stand);
      failReads(stand, await toError());

      expect(await runOf(stand)).toMatchObject({ questions: { stoppedBy: "REFUSED" } });
      expect(countCharges(stand)).toBe(0);
      expect(await listAllRenewals(due)).toEqual([]);
      await expectNobodyInTheGrace(due, ended);
      expect(observers.linesOf(REFUSED)).toHaveLength(1);
    },
  );
});
