import { afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  PURCHASE_NOW,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createRenewingSubscription,
  createSubscriber,
  type RowForm,
} from "../../test/renewal-fixtures";
import {
  createPaidSubscription,
  createProductOnSale,
  readSubscription,
} from "../../test/storefront-fixtures";

import { endDueSubscriptions, stopDeletedAthletes } from "./subscription-end";

const ROWS_A_RUN = 300;

let ids = createBillingFixtureIds();

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
  ids = createBillingFixtureIds();
});

const createEndedRows = async (count: number): Promise<{ id: string; endedAt: Date }[]> => {
  const onSale = await createProductOnSale(ids);
  const users = await cleanupRaw.user.createManyAndReturn({
    data: Array.from({ length: count }, () => ({
      email: `ended-${crypto.randomUUID()}@example.test`,
    })),
    select: { id: true },
  });

  ids.buyerIds.push(...users.map(({ id }) => id));

  const rows = await cleanupRaw.subscription.createManyAndReturn({
    data: users.map(({ id: userId }, index) => ({
      userId,
      productId: onSale.product.id,
      priceId: onSale.price.id,
      provider: "MONOBANK" as const,
      status: "ACTIVE" as const,
      autoRenew: false,
      currentPeriodStart: after(PURCHASE_NOW, -28 * MS_PER_DAY),
      currentPeriodEnd: after(PURCHASE_NOW, (index - count) * MS_PER_MINUTE),
    })),
    select: { id: true, currentPeriodEnd: true },
  });

  return rows.map(({ id, currentPeriodEnd }) => ({ id, endedAt: currentPeriodEnd }));
};

const listOpen = async (): Promise<string[]> =>
  (
    await cleanupRaw.subscription.findMany({
      where: { userId: { in: ids.buyerIds }, status: "ACTIVE" },
      select: { id: true },
    })
  ).map(({ id }) => id);

describe("one run over the rows that ended", () => {
  it("ends the 300 oldest and leaves the rest to the next run", async () => {
    const rows = await createEndedRows(ROWS_A_RUN + 2);
    const latest = [...rows]
      .sort((one, other) => other.endedAt.getTime() - one.endedAt.getTime())
      .slice(0, 2)
      .map(({ id }) => id);

    expect(await endDueSubscriptions(PURCHASE_NOW)).toBe(ROWS_A_RUN);
    expect((await listOpen()).sort()).toEqual(latest.sort());
    expect(await endDueSubscriptions(PURCHASE_NOW)).toBe(2);
    expect(await listOpen()).toEqual([]);
  });

  it("tells of a row that cannot be written and ends the others", async () => {
    const [first, second, third] = await createEndedRows(3);

    if (first === undefined || second === undefined || third === undefined) {
      throw new Error("three rows were not created");
    }

    const { reports } = observeBilling();
    const refusal = await refuseWrites({
      table: "app_subscriptions",
      column: "id",
      value: second.id,
    });

    try {
      expect(await endDueSubscriptions(PURCHASE_NOW)).toBe(2);
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await listOpen()).toEqual([second.id]);
    expect(reports).toHaveLength(1);
    expect(textOf(reports)).toContain(second.id);
  });
});

const FORMS: RowForm[] = ["running", "due", "in-grace"];

describe("the subscriptions of a deleted athlete", () => {
  it("lose their card and their auto-renewal in one run, and another athlete's keep them", async () => {
    const deleted = await createPurchaseStand(ids);
    const rows = [];

    for (const form of FORMS) {
      const stand = { ...deleted, onSale: await createProductOnSale(ids) };

      rows.push((await createRenewingSubscription(stand, { form })).subscription);
    }

    const other = await createSubscriber(ids);

    await cleanupRaw.user.update({
      where: { id: deleted.buyer.id },
      data: { deletedAt: PURCHASE_NOW },
    });

    expect(await stopDeletedAthletes(PURCHASE_NOW)).toBe(FORMS.length);

    const stopped = await Promise.all(rows.map(({ id }) => readSubscription(id)));

    expect(stopped.map(({ autoRenew, cardToken }) => ({ autoRenew, cardToken }))).toEqual(
      FORMS.map(() => ({ autoRenew: false, cardToken: null })),
    );
    expect(await readSubscription(other.subscription.id)).toEqual(other.subscription);

    expect(await stopDeletedAthletes(after(PURCHASE_NOW, MS_PER_DAY))).toBe(0);
    expect(await Promise.all(rows.map(({ id }) => readSubscription(id)))).toEqual(stopped);
  });

  it("lose a card that a one-off row still holds", async () => {
    const { buyer, onSale } = await createPurchaseStand(ids);
    const { id } = await createPaidSubscription(buyer.id, onSale, {
      autoRenew: false,
      cardToken: "synthetic-ciphertext",
      currentPeriodStart: PURCHASE_NOW,
      currentPeriodEnd: after(PURCHASE_NOW, MS_PER_DAY),
    });

    await cleanupRaw.user.update({ where: { id: buyer.id }, data: { deletedAt: PURCHASE_NOW } });

    expect(await stopDeletedAthletes(PURCHASE_NOW)).toBe(1);
    expect(await readSubscription(id)).toMatchObject({ autoRenew: false, cardToken: null });
  });
});
