import { type PurchaseOrder, type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createInvitingCoach,
  createLink,
  createOrderStand,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsStranger, orderDataOf } from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_SECOND } from "../../test/purchase-stand";
import { createTestPurchase, readPurchase } from "../../test/storefront-fixtures";

import { runRetentionSweep } from "./run-retention-sweep";

const NOW = new Date("2026-03-10T03:00:00.000Z");
const THIRTY_DAYS_AGO = NOW.getTime() - 30 * MS_PER_DAY;
const JUST_OVER = new Date(THIRTY_DAYS_AGO - MS_PER_SECOND);
const JUST_UNDER = new Date(THIRTY_DAYS_AGO + MS_PER_SECOND);
const FORTY_DAYS_AGO = new Date(NOW.getTime() - 40 * MS_PER_DAY);

const ids = createBillingFixtureIds();
let stand: OrderStand;

beforeEach(async () => {
  observeBilling();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  stand = await createOrderStand(ids);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const payOrderOf = async ({ id, email }: User, isAccountOpened: boolean): Promise<void> => {
  const { id: purchaseId } = await createTestPurchase(id, stand.onSale, FORTY_DAYS_AGO, {
    stage: "PAID",
    deliveredAt: FORTY_DAYS_AGO,
  });

  await cleanupRaw.purchaseOrder.create({
    data: {
      ...orderDataOf(stand),
      email,
      stage: "PAID",
      purchaseId,
      isAccountOpened,
      createdAt: FORTY_DAYS_AGO,
    },
  });
};

const createDeadLinkOfCoach = async (userId: string, consumedAt: Date | null = null) => {
  const { id: createdByAdminId } = await createInvitingCoach(ids);

  return (await createLink(userId, { createdAt: FORTY_DAYS_AGO, createdByAdminId, consumedAt }))
    .link;
};

const findLink = (id: string) => cleanupRaw.userInviteToken.findUnique({ where: { id } });

describe("a link of a person that has been dead for forty days", () => {
  it.each([
    ["expired", null],
    ["replaced", FORTY_DAYS_AGO],
  ])(
    "stays while the account that an order opened has no password: %s",
    async (_name, consumedAt) => {
      const account = await createAccount(ids);

      await payOrderOf(account, true);

      const link = await createDeadLinkOfCoach(account.id, consumedAt);

      await runRetentionSweep();

      expect(await findLink(link.id)).toEqual(link);
    },
  );

  it("goes when the account that an order opened has a password", async () => {
    const holder = await createHolder(ids);

    await payOrderOf(holder, true);

    const link = await createDeadLinkOfCoach(holder.id);

    await runRetentionSweep();

    expect(await findLink(link.id)).toBeNull();
  });

  it("goes when the account paid by an order that did not open it", async () => {
    const account = await createAccount(ids);

    await payOrderOf(account, false);

    const link = await createDeadLinkOfCoach(account.id);

    await runRetentionSweep();

    expect(await findLink(link.id)).toBeNull();
  });

  it("still closes the repair of the address after the sweep", async () => {
    const { account, secret } = await buyAsStranger(stand);

    await createDeadLinkOfCoach(account.id);
    await runRetentionSweep();

    expect(await stand.orders.fixEmail({ secret, email: newEmail() })).toEqual({
      outcome: "WRITE_TO_US",
    });
  });
});

describe("the order of an account holder whose purchase never got an invoice", () => {
  it.each(["CLAIMED", "UNCONFIRMED"] as const)(
    "is deleted a second after its 30 days and kept a second before them, and the purchase stays: %s",
    async (stage) => {
      const purchase = await createTestPurchase(stand.buyer.id, stand.onSale, JUST_OVER, { stage });
      const [old, young] = await Promise.all(
        [JUST_OVER, JUST_UNDER].map((createdAt) =>
          cleanupRaw.purchaseOrder.create({
            data: {
              ...orderDataOf(stand),
              email: newEmail(),
              stage: "SIGN_IN",
              purchaseId: purchase.id,
              createdAt,
            },
          }),
        ),
      );

      await runRetentionSweep();

      const kept = await cleanupRaw.purchaseOrder.findMany({
        where: { id: { in: [old?.id ?? "", young?.id ?? ""] } },
      });

      expect(kept).toEqual([young]);
      expect(purchase.providerRef).toBeNull();
      expect(await readPurchase(purchase.id)).toEqual(purchase);
    },
  );

  it.each(["CLAIMED", "UNCONFIRMED"] as const)(
    "is kept at 31 days while that purchase is of this minute, and deleted when it is as old: %s",
    async (stage) => {
      const createdAt = new Date(NOW.getTime() - 31 * MS_PER_DAY);
      const orders: PurchaseOrder[] = [];

      for (const startedAt of [NOW, createdAt]) {
        const { id } = await createTestPurchase(stand.buyer.id, stand.onSale, startedAt, { stage });

        orders.push(
          await cleanupRaw.purchaseOrder.create({
            data: {
              ...orderDataOf(stand),
              email: newEmail(),
              stage: "SIGN_IN",
              purchaseId: id,
              createdAt,
            },
          }),
        );
      }

      await runRetentionSweep();

      const kept = await cleanupRaw.purchaseOrder.findMany({
        where: { id: { in: orders.map(({ id }) => id) } },
      });

      expect(kept).toEqual(orders.slice(0, 1));
    },
  );
});
