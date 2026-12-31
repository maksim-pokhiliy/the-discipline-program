import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  cleanupOrderFixtures,
  createOrderStandWithoutPassword,
  listLinksOf,
  listLiveLinksOf,
  listOrdersFor,
  type OrderStand,
  useUpLetters,
} from "../../test/order-fixtures";
import { requestOf } from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import { createAppliedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createRenewingSubscription,
  createSecondCover,
  type RowForm,
} from "../../test/renewal-fixtures";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  createTestPurchase,
  type ProductOnSale,
} from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Asked = { asked: ProductOnSale; paidPurchaseId: string };

const askWhatRenews = async (stand: OrderStand): Promise<Asked> => {
  const { purchase } = await createRenewingSubscription(stand, { form: "running" });

  return { asked: stand.onSale, paidPurchaseId: purchase.id };
};

const askWhatIsCovered = async (stand: OrderStand): Promise<Asked> => {
  const cover = await createSecondCover(ids, stand);
  const paid = await createTestPurchase(stand.buyer.id, cover.stand.onSale, stand.clock.now(), {
    stage: "PAID",
    deliveredAt: stand.clock.now(),
  });

  return { asked: stand.onSale, paidPurchaseId: paid.id };
};

const askWhatIsNotDelivered = async (stand: OrderStand): Promise<Asked> => {
  const paidAt = after(stand.clock.now(), -MS_PER_DAY);
  const { purchase } = await createAppliedPurchase(stand, {
    period: { paidAt, periodStart: paidAt, periodEnd: after(paidAt, 28 * MS_PER_DAY) },
  });

  return { asked: stand.onSale, paidPurchaseId: purchase.id };
};

const askNextToACharge = async (stand: OrderStand): Promise<Asked> => {
  const { purchase } = await createRenewingSubscription(stand, { form: "in-grace" });
  const asked = await createProductOnSale(ids, {
    plans: [...stand.onSale.plans, await createPlanOnSale(ids)],
  });

  await createRenewalRecord(stand);

  return { asked, paidPurchaseId: purchase.id };
};

const NOT_TO_BE_SOLD: [name: string, prepare: (stand: OrderStand) => Promise<Asked>][] = [
  ["his subscription renews by itself", askWhatRenews],
  ["every plan of the program is covered already", askWhatIsCovered],
  ["his payment for it is not delivered yet", askWhatIsNotDelivered],
  ["a charge of a program that shares a plan has no outcome", askNextToACharge],
];

const startFor = (stand: OrderStand, onSale: ProductOnSale, { email }: User) =>
  stand.orders.start(requestOf({ onSale }, { email }));

describe("a start for an athlete without a password who cannot be sold to now", () => {
  it.each(NOT_TO_BE_SOLD)(
    "opens no page and sends his letter again when %s",
    async (_name, prepare) => {
      const stand = await createOrderStandWithoutPassword(ids);
      const { buyer } = stand;
      const { asked, paidPurchaseId } = await prepare(stand);

      expect(await startFor(stand, asked, buyer)).toEqual({ outcome: "SET_PASSWORD" });
      expect(await listOrdersFor({ onSale: asked })).toEqual([]);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
      expect(await listOwedEmails(buyer.id)).toMatchObject([
        { kind: "ACTIVE", eventKey: expect.stringContaining(`active:${paidPurchaseId}:again:`) },
      ]);
      expect(await listLiveLinksOf(buyer.id)).toMatchObject([{ createdByAdminId: null }]);
    },
  );

  it("answers the same and sends nothing when the letters of the day are used up", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock } = stand;
    const { asked } = await askWhatRenews(stand);
    const links = await useUpLetters(buyer.id, clock.now());

    expect(await startFor(stand, asked, buyer)).toEqual({ outcome: "SET_PASSWORD" });
    expect(await listOwedEmails(buyer.id)).toEqual([]);
    expect(await listLinksOf(buyer.id)).toEqual(links);
  });

  it("answers to write to us when he has no payment to write a letter about", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock, onSale } = stand;

    await createPaidSubscription(buyer.id, onSale, {
      autoRenew: true,
      currentPeriodStart: after(clock.now(), -MS_PER_DAY),
      currentPeriodEnd: after(clock.now(), MS_PER_DAY),
    });

    expect(await startFor(stand, onSale, buyer)).toEqual({ outcome: "WRITE_TO_US" });
    expect(await listOrdersFor(stand)).toEqual([]);
    expect(await listLinksOf(buyer.id)).toEqual([]);
    expect(await listOwedEmails(buyer.id)).toEqual([]);
    expect(stand.payment.calls).toEqual([]);
  });
});

const ONE_OFF = { autoRenew: false, cardToken: null };
const CAN_BE_SOLD: [name: string, form: RowForm, subscription: Partial<typeof ONE_OFF>][] = [
  ["runs to its end and does not renew", "running", ONE_OFF],
  ["is in the grace", "in-grace", {}],
  ["is cancelled", "cancelled", {}],
  ["is over", "expired", {}],
];

describe("a start for an athlete without a password who can be sold to", () => {
  it.each(CAN_BE_SOLD)(
    "gives him a page when his subscription %s",
    async (_name, form, subscription) => {
      const stand = await createOrderStandWithoutPassword(ids);

      await createRenewingSubscription(stand, { form, subscription });

      expect(await startFor(stand, stand.onSale, stand.buyer)).toMatchObject({ outcome: "PAGE" });
      expect(await listOwedEmails(stand.buyer.id)).toEqual([]);
    },
  );
});
