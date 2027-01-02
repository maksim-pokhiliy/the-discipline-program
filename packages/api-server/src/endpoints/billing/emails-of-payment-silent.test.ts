import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { setPassword } from "../../test/order-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase, readSubscriptionTo } from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_DAY, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createRenewingSubscription,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";
import { createProductOnSale } from "../../test/storefront-fixtures";

const RETURNED_IN_PART = 40_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type PurchaseOverrides = NonNullable<Parameters<typeof createInvoicedPurchase>[1]>;

const createPaidPage = async (overrides: PurchaseOverrides = {}) => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, overrides);

  payInvoice(paid.invoice, stand.clock.now());

  return { stand, paid };
};

const kindsOf = ({ buyer }: PurchaseStand) => listOwedKinds(buyer.id);

const learnOfADayAfter = async (ms: number) => {
  const { stand, paid } = await createPaidPage({ periodCount: 1, periodUnit: "DAY" });

  await setPassword(stand.buyer.id);
  stand.clock.advance(ms);
  await settleByMessage(stand, paid);

  return kindsOf(stand);
};

const learnOfRefund = async (returnedCents?: number) => {
  const { stand, paid } = await createPaidPage();

  refundInvoice(paid.invoice, stand.clock.now(), returnedCents);
  await settleByMessage(stand, paid);

  return kindsOf(stand);
};

const start = async (amountCents: number) => {
  const onSale = await createProductOnSale(ids, { price: { amountCents, autoRenew: false } });
  const stand = await createPurchaseStand(ids, onSale);

  await stand.api.start(stand.buyer.id, { priceId: onSale.price.id, autoRenew: false });

  for (const invoice of stand.payment.invoices) {
    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));
  }

  const row = await readSubscriptionTo(stand.buyer.id, onSale);

  return { provider: row?.provider, kinds: await kindsOf(stand) };
};

describe("a payment that gives no day", () => {
  it("is told of only while its period runs", async () => {
    expect({
      over: await learnOfADayAfter(MS_PER_DAY),
      running: await learnOfADayAfter(MS_PER_DAY - 1),
    }).toEqual({ over: [], running: ["ACTIVE"] });
  });

  it("is not told of when it is first seen refunded in full, and is when in part", async () => {
    expect({
      inFull: await learnOfRefund(),
      inPart: await learnOfRefund(RETURNED_IN_PART),
    }).toEqual({ inFull: [], inPart: ["ACTIVE"] });
  });
});

const createPaidRenewal = async (overrides: PurchaseOverrides = {}) => {
  const stand = await createPurchaseStand(ids);

  await createRenewingSubscription(stand);

  const paid = await createInvoicedRenewal(stand, { purchase: { startedBy: "RUN", ...overrides } });

  payInvoice(paid.invoice, stand.clock.now());

  return { stand, paid };
};

const learnOfRenewedDayAfter = async (ms: number) => {
  const { stand, paid } = await createPaidRenewal({ periodCount: 1, periodUnit: "DAY" });

  stand.clock.advance(ms);
  await settleByMessage(stand, paid);

  return kindsOf(stand);
};

const learnOfReturnedRenewal = async (returnedCents?: number) => {
  const { stand, paid } = await createPaidRenewal();

  refundInvoice(paid.invoice, stand.clock.now(), returnedCents);
  await settleByMessage(stand, paid);

  return kindsOf(stand);
};

describe("a renewal that gives no day", () => {
  it("is told of only while its period runs", async () => {
    expect({
      over: await learnOfRenewedDayAfter(MS_PER_DAY),
      running: await learnOfRenewedDayAfter(MS_PER_DAY - 1),
    }).toEqual({ over: [], running: ["RENEWED"] });
  });

  it("is not told of when it is first seen refunded in full, and is when in part", async () => {
    expect({
      inFull: await learnOfReturnedRenewal(),
      inPart: await learnOfReturnedRenewal(RETURNED_IN_PART),
    }).toEqual({ inFull: [], inPart: ["RENEWED"] });
  });
});

describe("a free grant", () => {
  it("brings no email, and a paid purchase brings one", async () => {
    expect({ free: await start(0), paid: await start(100) }).toEqual({
      free: { provider: "FREE", kinds: [] },
      paid: { provider: "MONOBANK", kinds: ["ACTIVE"] },
    });
  });
});

const payAPage = async (stand: PurchaseStand) => {
  const page = await createInvoicedPurchase(stand);

  payInvoice(page.invoice, stand.clock.now());
  await settleByMessage(stand, page);
};

const payACharge = async (stand: PurchaseStand) => {
  await createRenewingSubscription(stand);

  const charge = await createInvoicedRenewal(stand);

  payInvoice(charge.invoice, stand.clock.now());
  await settleByMessage(stand, charge);
};

const payAs = async (
  pay: (stand: PurchaseStand) => Promise<void>,
  athlete: "deleted" | "present",
) => {
  const stand = await createPurchaseStand(ids);

  if (athlete === "deleted") {
    await cleanupRaw.user.update({
      where: { id: stand.buyer.id },
      data: { deletedAt: after(stand.clock.now(), -MS_PER_DAY) },
    });
  }

  await pay(stand);

  return kindsOf(stand);
};

describe("a payment of a deleted athlete", () => {
  it.each([
    ["a purchase", payAPage, "ACTIVE"],
    ["a renewal", payACharge, "RENEWED"],
  ] as const)("brings no email, and a present one's does: %s", async (_name, pay, kind) => {
    expect({
      deleted: await payAs(pay, "deleted"),
      present: await payAs(pay, "present"),
    }).toEqual({ deleted: [], present: [kind] });
  });
});

describe("a refund that comes after the payment was told of", () => {
  it.each([
    ["in full", undefined],
    ["in part", RETURNED_IN_PART],
  ])("brings no email of its own: %s", async (_name, returnedCents) => {
    const { stand, paid } = await createPaidPage();

    await settleByMessage(stand, paid);
    stand.clock.advance(MS_PER_DAY);
    refundInvoice(paid.invoice, stand.clock.now(), returnedCents);
    await settleByMessage(stand, paid);

    expect(await kindsOf(stand)).toEqual(["ACTIVE"]);
  });
});
