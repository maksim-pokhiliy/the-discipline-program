import { type BillingProvider } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { createNeighbour, readRow, runOf } from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createSubscriber, type RenewingOptions } from "../../test/renewal-fixtures";

const ONE_OFF: RenewingOptions = { subscription: { autoRenew: false, cardToken: null } };
const MINUTES_PAST_THE_END = [1, 3, 2];
const NOT_PAID_BY_CARD: BillingProvider[] = ["MANUAL", "FREE"];

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const deleteAthlete = async ({ buyer }: PurchaseStand): Promise<void> => {
  await cleanupRaw.user.update({ where: { id: buyer.id }, data: { deletedAt: PURCHASE_NOW } });
};

describe("a renewing row that Monobank did not sell", () => {
  it.each(NOT_PAID_BY_CARD)("is not among the charges of a run: %s", async (provider) => {
    const { stand, subscription } = await createSubscriber(ids, { subscription: { provider } });

    expect((await runOf(stand)).charges).toMatchObject({ done: 0, failed: 0, notCharged: 0 });
    expect(stand.payment.calls).toEqual([]);
    expect(await readRow(stand)).toEqual(subscription);
  });
});

describe("the ends of a run", () => {
  it("are written from the oldest to the latest", async () => {
    const stand = await createPurchaseStand(ids);
    const rows: { id: string; minutes: number }[] = [];

    for (const minutes of MINUTES_PAST_THE_END) {
      const endsAt = after(PURCHASE_NOW, -minutes * MS_PER_MINUTE);
      const { id } = await readRow(await createNeighbour(ids, stand, { ...ONE_OFF, endsAt }));

      rows.push({ id, minutes });
    }

    expect(await runOf(stand)).toMatchObject({ ended: MINUTES_PAST_THE_END.length });

    const oldestFirst = [...rows].sort((one, other) => other.minutes - one.minutes);

    expect(observers.linesOf("billing.subscription.ended").map(({ data }) => data)).toMatchObject(
      oldestFirst.map(({ id: subscriptionId }) => ({ subscriptionId })),
    );
  });

  it("come after the stop of a deleted athlete, whose due row ends in the same run", async () => {
    const { stand } = await createSubscriber(ids);

    await deleteAthlete(stand);

    expect(await runOf(stand)).toMatchObject({ stopped: 1, ended: 1 });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: PURCHASE_NOW });
    expect(stand.payment.calls).toEqual([]);
  });

  it("and the stop of a deleted athlete are written before Monobank is asked", async () => {
    const stand = await createPurchaseStand(ids);
    const ended = await createNeighbour(ids, stand, ONE_OFF);
    const deleted = await createNeighbour(ids, stand, { form: "running" });
    const seen: Awaited<ReturnType<typeof readRow>>[] = [];

    await deleteAthlete(deleted);
    await createInvoicedPurchase(stand, {
      createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
      expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
    });
    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        seen.push(await readRow(ended), await readRow(deleted));
      }
    };

    await runOf(stand);

    expect(seen).toMatchObject([{ status: "EXPIRED" }, { autoRenew: false, cardToken: null }]);
  });
});
