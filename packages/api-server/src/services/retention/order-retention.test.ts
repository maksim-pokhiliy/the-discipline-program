import { type Prisma, type PurchaseOrder } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds, createTrackedWebhookEvent } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createInvitingCoach,
  createLink,
  newEmail,
} from "../../test/order-fixtures";
import { orderDataOf } from "../../test/order-flows";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_SECOND,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createTestPurchase } from "../../test/storefront-fixtures";

import { runRetentionSweep } from "./run-retention-sweep";

const NOW = new Date("2026-03-10T03:00:00.000Z");
const THIRTY_DAYS_MS = 30 * MS_PER_DAY;
const JUST_OVER = new Date(NOW.getTime() - THIRTY_DAYS_MS - MS_PER_SECOND);
const JUST_UNDER = new Date(NOW.getTime() - THIRTY_DAYS_MS + MS_PER_SECOND);
const LONG_AGO = new Date(NOW.getTime() - 400 * MS_PER_DAY);

const ids = createBillingFixtureIds();
let stand: PurchaseStand;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  stand = await createPurchaseStand(ids);
});

afterEach(async () => {
  vi.useRealTimers();
  await cleanupOrderFixtures(ids);
});

type OrderData = Partial<Omit<Prisma.PurchaseOrderCreateManyInput, "email">>;

const createOrder = (data: OrderData): Promise<PurchaseOrder> =>
  cleanupRaw.purchaseOrder.create({ data: { ...orderDataOf(stand), email: newEmail(), ...data } });

const createHeldPurchase = async (
  overrides: Partial<Prisma.PurchaseUncheckedCreateInput>,
): Promise<string> =>
  (await createTestPurchase(stand.buyer.id, stand.onSale, LONG_AGO, overrides)).id;

const listKept = async (orders: PurchaseOrder[]): Promise<string[]> => {
  const kept = await cleanupRaw.purchaseOrder.findMany({
    where: { id: { in: orders.map(({ id }) => id) } },
  });

  return kept.map(({ id }) => id);
};

const expectOnlyYoungKept = async (data: OrderData): Promise<void> => {
  const old = await createOrder({ ...data, createdAt: JUST_OVER });
  const young = await createOrder({ ...data, createdAt: JUST_UNDER });
  const countBefore = await cleanupRaw.purchaseOrder.count();
  const { purchaseOrderDeleted } = await runRetentionSweep();

  expect(await listKept([old, young])).toEqual([young.id]);
  expect(purchaseOrderDeleted).toBe(countBefore - (await cleanupRaw.purchaseOrder.count()));
};

describe("an order that nobody paid", () => {
  it.each(["CLAIMED", "CLOSED", "SIGN_IN"] as const)(
    "is deleted a second after its 30 days and kept a second before them: %s",
    async (stage) => {
      await expectOnlyYoungKept({ stage });
    },
  );

  it("is deleted when the purchase it led an athlete to closed unpaid, and that purchase stays", async () => {
    const purchaseId = await createHeldPurchase({ stage: "CLOSED" });

    await expectOnlyYoungKept({ stage: "SIGN_IN", purchaseId });

    expect(await cleanupRaw.purchase.count({ where: { id: purchaseId } })).toBe(1);
  });

  it("is deleted when the messages about it are all worked off, and the messages stay", async () => {
    const old = await createOrder({ stage: "CLOSED", createdAt: JUST_OVER });
    const event = await createTrackedWebhookEvent(ids, { orderId: old.id, processedAt: JUST_OVER });

    await runRetentionSweep();

    expect(await listKept([old])).toEqual([]);
    expect(
      await cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id: event.id } }),
    ).toEqual({ ...event, orderId: null });
  });
});

describe("an order with money or a doubt about it", () => {
  const expectKeptBeside = async (order: PurchaseOrder): Promise<void> => {
    const unpaid = await createOrder({ stage: "CLOSED", createdAt: LONG_AGO });

    await runRetentionSweep();

    expect(await listKept([unpaid, order])).toEqual([order.id]);
    expect(await cleanupRaw.purchaseOrder.findUnique({ where: { id: order.id } })).toEqual(order);
  };

  it.each(["OPEN", "UNCONFIRMED", "REFUNDED"] as const)("is kept at any age: %s", async (stage) => {
    await expectKeptBeside(await createOrder({ stage, createdAt: LONG_AGO }));
  });

  it("is kept at any age with its purchase", async () => {
    const purchaseId = await createHeldPurchase({ stage: "PAID", deliveredAt: LONG_AGO });

    await expectKeptBeside(await createOrder({ stage: "PAID", purchaseId, createdAt: LONG_AGO }));
  });

  it.each(["CLAIMED", "CLOSED", "SIGN_IN"] as const)(
    "is kept while a message about it is not worked off: %s",
    async (stage) => {
      const order = await createOrder({ stage, createdAt: LONG_AGO });

      await createTrackedWebhookEvent(ids, { orderId: order.id });
      await expectKeptBeside(order);
    },
  );

  it.each([
    ["open", { stage: "OPEN" }],
    ["unconfirmed", { stage: "UNCONFIRMED", providerRef: "synthetic-invoice-of-a-doubt" }],
    ["paid", { stage: "PAID", deliveredAt: LONG_AGO }],
    ["closed after it was paid", { stage: "CLOSED", deliveredAt: LONG_AGO }],
  ] as const)("is kept when the purchase it led an athlete to is %s", async (_name, overrides) => {
    const purchaseId = await createHeldPurchase(overrides);

    await expectKeptBeside(
      await createOrder({ stage: "SIGN_IN", purchaseId, createdAt: LONG_AGO }),
    );
  });
});

describe("a dead link of forty days", () => {
  const FORTY_DAYS_AGO = new Date(NOW.getTime() - 40 * MS_PER_DAY);

  const isKeptAfterSweep = async (id: string): Promise<boolean> => {
    await runRetentionSweep();

    return (await cleanupRaw.userInviteToken.count({ where: { id } })) === 1;
  };

  it.each([
    ["expired", null],
    ["replaced", FORTY_DAYS_AGO],
  ])("stays when a payment brought it and no password was set: %s", async (_name, consumedAt) => {
    const { id: userId } = await createAccount(ids);
    const { link } = await createLink(userId, { createdAt: FORTY_DAYS_AGO, consumedAt });

    expect(await isKeptAfterSweep(link.id)).toBe(true);
    expect(await cleanupRaw.userInviteToken.findUnique({ where: { id: link.id } })).toEqual(link);
  });

  it("goes when a payment brought it and the account has a password", async () => {
    const { id: userId } = await createHolder(ids);
    const { link } = await createLink(userId, { createdAt: FORTY_DAYS_AGO });

    expect(await isKeptAfterSweep(link.id)).toBe(false);
  });

  it("goes as today when a coach sent it, with or without a password", async () => {
    const coach = await createInvitingCoach(ids);
    const accounts = [await createAccount(ids), await createHolder(ids)];
    const links = await Promise.all(
      accounts.map(({ id }) =>
        createLink(id, { createdAt: FORTY_DAYS_AGO, createdByAdminId: coach.id }),
      ),
    );

    await runRetentionSweep();

    expect(
      await cleanupRaw.userInviteToken.count({
        where: { id: { in: links.map(({ link }) => link.id) } },
      }),
    ).toBe(0);
  });
});
