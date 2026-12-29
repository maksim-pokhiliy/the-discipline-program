import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InternalServerError } from "@repo/errors";

import {
  jsonResponse,
  makeChargeReply,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  answerChargesWith,
  createNeighbour,
  listRenewals,
  payCharges,
  readRow,
  renew,
  runOf,
} from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createSubscriber } from "../../test/renewal-fixtures";

const REFUSALS_A_RUN = 5;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createRowsWithoutTitle = async (stand: PurchaseStand, count: number): Promise<void> => {
  for (let place = 0; place < count; place++) {
    const { onSale } = await createNeighbour(ids, stand, {
      endsAt: after(PURCHASE_NOW, (place - count) * MS_PER_MINUTE),
    });

    await cleanupRaw.product.update({ where: { id: onSale.product.id }, data: { title: "" } });
  }
};

const createWorld = async (invalidRows: number) => {
  const stand = await createPurchaseStand(ids);

  await createRowsWithoutTitle(stand, invalidRows);

  const last = await createNeighbour(ids, stand);

  payCharges(stand);
  answerChargesWith(stand, async () => jsonResponse(200, makeChargeReply()));

  return { stand, last };
};

describe("a charge whose request our schema refuses", () => {
  it("does not end the charges of the run", async () => {
    const { stand, last } = await createWorld(1);

    expect((await runOf(stand)).charges).toMatchObject({ notTaken: 1, paid: 1, stoppedBy: null });
    expect(await listRenewals(last)).toMatchObject([{ stage: "PAID" }]);
  });

  it("is one of the five refusals that end them", async () => {
    const { stand, last } = await createWorld(REFUSALS_A_RUN);

    expect((await runOf(stand)).charges).toMatchObject({
      notTaken: REFUSALS_A_RUN,
      paid: 0,
      stoppedBy: "LIMIT",
    });
    expect(await listRenewals(last)).toEqual([]);
    expect(await readRow(last)).toMatchObject({ nextChargeAt: null });
  });
});

describe("a charge refused with a code that is a number", () => {
  it("keeps a code that says so and stays without an answer", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.beforeCharge = async () => {
      throw new InternalServerError("monobank refused the request", { status: 400, errCode: 59 });
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLAIMED", failureCode: "HTTP_400:UNREADABLE_CODE" },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", graceEndsAt: null });
  });
});
