import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { FAULTS } from "../../test/billing-fault-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  failReads,
  listRenewals,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after, createSubscriber, REPEAT_MS } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("the next charge of a row that a run could not charge", () => {
  it("stays where another writer moved it while Monobank was asked", async () => {
    const { stand, subscription } = await createSubscriber(ids, {
      subscription: { cardToken: null },
    });
    const nextChargeAt = after(PURCHASE_NOW, 3 * MS_PER_HOUR);

    stand.payment.hooks.beforeFetch = async () => {
      await cleanupRaw.subscription.update({
        where: { id: subscription.id },
        data: { nextChargeAt },
      });

      throw new TimeoutError();
    };

    expect((await runOf(stand)).charges).toMatchObject({ notCharged: 1, stoppedBy: "OUTAGE" });
    expect(await readRow(stand)).toMatchObject({ nextChargeAt });
  });

  it("stays a day away when the claim was written and the payment was not", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    const refused = await refuseWrites({
      table: "app_transactions",
      column: "userId",
      value: stand.buyer.id,
    });

    try {
      expect((await runOf(stand)).charges).toMatchObject({ failed: 1 });
    } finally {
      await refused.allow();
    }

    expect(await readRow(stand)).toMatchObject({ nextChargeAt: after(PURCHASE_NOW, REPEAT_MS) });
  });
});

describe("a charge that was sent and whose invoice Monobank does not show", () => {
  it.each(FAULTS)("ends the charges of the run: $fault", async ({ stoppedBy, toError }) => {
    const { stand } = await createSubscriber(ids, { endsAt: after(PURCHASE_NOW, -MS_PER_HOUR) });
    const next = await createNeighbour(ids, stand);

    payCharges(stand);
    failReads(stand, await toError());

    expect((await runOf(stand)).charges).toMatchObject({ paid: 0, unanswered: 1, stoppedBy });
    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLAIMED", providerRef: expect.any(String) },
    ]);
    expect(await listRenewals(next)).toEqual([]);
  });
});
