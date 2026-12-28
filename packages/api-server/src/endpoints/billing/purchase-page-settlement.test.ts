import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import {
  createPlanOnSale,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

const RECOVERY_FAILED = "billing.recovery.failed";
const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING" };

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type Scene = { stand: PurchaseStand; first: InvoicedPurchase; second: InvoicedPurchase };

const createScene = async (): Promise<Scene> => {
  const plans = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
  const stand = await createPurchaseStand(ids, await createProductOnSale(ids, { plans }));
  const pages: InvoicedPurchase[] = [];

  for (const plan of plans) {
    const onSale = await createProductOnSale(ids, { plans: [plan] });

    pages.push(await createInvoicedPurchase({ ...stand, onSale }));
    stand.clock.advance(MS_PER_MINUTE);
  }

  const [first, second] = pages;

  if (first === undefined || second === undefined) {
    throw new Error("the scene has two pages in the way");
  }

  payInvoice(second.invoice, PAID_AT);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, first, second };
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const withdraw = async ({ onSale }: PurchaseStand): Promise<void> => {
  await cleanupRaw.price.update({ where: { id: onSale.price.id }, data: { isActive: false } });
};

const rejectFirstRead = ({ stand, first }: Scene): void => {
  stand.payment.hooks.beforeFetch = async (invoice) => {
    if (invoice === first.invoice) {
      throw new InternalServerError("monobank rejected the request");
    }
  };
};

describe("the second of two pages in the way, which is paid", () => {
  it("is applied after a failure of the first, which is the answer and is reported", async () => {
    const scene = await createScene();
    const { linesOf } = observeBilling();

    rejectFirstRead(scene);

    expect(await start(scene.stand)).toMatchObject({ kind: "refused", statusCode: 500 });
    expect(await readPurchase(scene.second.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(linesOf(RECOVERY_FAILED)).toMatchObject([
      { data: { purchaseId: scene.first.purchase.id } },
    ]);
  });

  it.each([
    ["in a round", async () => undefined],
    ["behind a refusal", withdraw],
  ])("is applied %s while the first is being paid", async (_name, prepare) => {
    const { stand, first, second } = await createScene();
    const { reports } = observeBilling();

    first.invoice.status = "PROCESSING";
    await prepare(stand);

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(await readPurchase(second.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(reports).toEqual([]);
  });

  it("is applied behind a refusal after a mismatch of the first", async () => {
    const { stand, first, second } = await createScene();
    const { reports } = observeBilling();

    payInvoice(first.invoice, PAID_AT);
    first.invoice.facts = { ...first.invoice.facts, amountCents: 1 };
    await withdraw(stand);

    expect(await start(stand)).toMatchObject(PROCESSING);
    expect(await readPurchase(second.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(reports).toHaveLength(1);
  });

  it("is not read behind a refusal once Monobank does not answer", async () => {
    const { stand } = await createScene();
    const { linesOf } = observeBilling();

    await withdraw(stand);
    stand.payment.hooks.beforeFetch = async () => {
      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "NOT_FOR_SALE" });
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
  });
});
