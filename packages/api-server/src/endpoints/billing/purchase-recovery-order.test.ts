import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createAppliedPurchase,
  createInvoicedPurchase,
  type InvoicedPurchase,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createProductOnSale, readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const OLDER_ONES = 4;
const NOW = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const createStand = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  stand.clock.set(NOW);

  return stand;
};

type Place = (stand: PurchaseStand) => Promise<InvoicedPurchase>;

const placeElsewhere = async (stand: PurchaseStand, place: Place): Promise<InvoicedPurchase> => {
  const placed = await place({ ...stand, onSale: await createProductOnSale(ids) });

  stand.clock.advance(MS_PER_MINUTE);

  return placed;
};

const placeOlderOnes = async (stand: PurchaseStand, place: Place): Promise<InvoicedPurchase[]> => {
  const older: InvoicedPurchase[] = [];

  while (older.length < OLDER_ONES) {
    older.push(await placeElsewhere(stand, place));
  }

  return older;
};

const placeUndelivered: Place = (stand) =>
  createAppliedPurchase(stand, { purchase: { createdAt: stand.clock.now() } });

const askedAbout = ({ payment }: PurchaseStand): string[] =>
  payment.calls.flatMap(({ method, subject }) => (method === "fetchPurchase" ? [subject] : []));

const isDelivered = async ({ purchase }: InvoicedPurchase): Promise<boolean> =>
  (await readPurchase(purchase.id)).deliveredAt !== null;

describe("the order of the door of a start", () => {
  it("reads the asked product's, then the one a message tells of, then the oldest", async () => {
    const stand = await createStand();
    const older = await placeOlderOnes(stand, createInvoicedPurchase);
    const told = await placeElsewhere(stand, createInvoicedPurchase);
    const asked = await createInvoicedPurchase(stand, { stage: "PAID" });

    payInvoice(told.invoice, PAID_AT);
    payInvoice(asked.invoice, PAID_AT);
    await loseMessage(stand, told.invoice);

    const readsBefore = stand.payment.countCalls("fetchPurchase");

    await start(stand);

    expect(askedAbout(stand).slice(readsBefore)).toEqual(
      [asked, told, ...older.slice(0, OLDER_ONES - 1)].map(({ invoice }) => invoice.providerRef),
    );
  });

  it("delivers in the same order what is only left to deliver", async () => {
    const stand = await createStand();
    const older = await placeOlderOnes(stand, placeUndelivered);
    const told = await placeElsewhere(stand, placeUndelivered);
    const asked = await placeUndelivered(stand);

    await loseMessage(stand, told.invoice);
    await start(stand);

    expect(await Promise.all([asked, told, ...older].map(isDelivered))).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
  });
});
