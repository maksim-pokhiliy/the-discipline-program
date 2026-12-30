import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  DECLINED_BY_BANK,
  declineCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { refundInvoice } from "../../test/fake-payment";
import { addDeclinedAttempts, addOwnAttempt } from "../../test/grace-fixtures";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY } from "../../test/purchase-stand";
import { createSubscriber } from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

import { MAX_OWN_ATTEMPTS } from "./own-charge-rules";

const TWO_DAYS_MS = 2 * MS_PER_DAY;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const learnOfReturnedPageAfter = async (ms: number) => {
  const { stand } = await createSubscriber(ids, { form: "in-grace" });
  const page = await createInvoicedPurchase(stand, { kind: "PAY_NOW", autoRenew: true });

  stand.clock.advance(ms);
  refundInvoice(page.invoice, stand.clock.now());
  await settleByMessage(stand, page);
  await runHourly(stand, 1);

  return {
    autoRenew: (await readRow(stand)).autoRenew,
    kinds: await listOwedKinds(stand.buyer.id),
  };
};

describe("a page first seen refunded that turns the renewal off", () => {
  it("leaves the end of a grace that had run out told, and that of a running one untold", async () => {
    expect({
      over: await learnOfReturnedPageAfter(MS_PER_DAY),
      running: await learnOfReturnedPageAfter(0),
    }).toEqual({
      over: { autoRenew: false, kinds: ["CLOSED"] },
      running: { autoRenew: false, kinds: [] },
    });
  });
});

describe("the own attempts of an earlier grace", () => {
  it("take nothing from what the last day of this one offers", async () => {
    const subscriber = await createSubscriber(ids, { form: "in-grace" });
    const { stand } = subscriber;

    await addDeclinedAttempts(subscriber, MAX_OWN_ATTEMPTS - 1);
    await addOwnAttempt(subscriber, {
      stage: "CLOSED",
      failureCode: DECLINED_BY_BANK,
      ageMs: TWO_DAYS_MS,
    });
    declineCharges(stand);
    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "LAST_DAY", facts: { hasRetryLeft: true } },
    ]);
  });
});
