import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { listRenewals, readRow, renew } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";

const CHALLENGE = { challengeUrl: "https://bank.example.test/3ds" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("a challenge on an invoice that still awaits the payment", () => {
  it("is a decline without a read, and the payment is applied when it is told later", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      invoice.status = "AWAITING_PAYMENT";

      return CHALLENGE;
    };

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(stand.payment.countCalls("fetchPurchase")).toBe(0);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(stand.clock.now(), GRACE_MS),
    });

    const [charge] = await listRenewals(stand);
    const invoice = stand.payment.invoiceFor(charge?.id ?? "");

    expect(charge).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
      providerRef: invoice.providerRef,
    });

    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});
