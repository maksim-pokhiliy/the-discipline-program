import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeChargeInput } from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  isOpenAt,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  renew,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import { chargedInputOf } from "../../test/fake-payment-charge";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";

import { claimRenewal } from "./renewal-claim";

const HOURS_WITHOUT_AN_ANSWER = 23;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const dieAfterTheClaim = async () => {
  const { stand } = await createSubscriber(ids);
  const claim = await claimRenewal({
    userId: stand.buyer.id,
    productId: stand.onSale.product.id,
    now: stand.clock.now(),
  });

  if (claim.kind !== "claimed") {
    throw new Error(`the due row was not claimed: ${claim.kind}`);
  }

  payCharges(stand);

  return { stand, purchase: claim.purchase };
};

const dieAfterTheCall = async (): Promise<{ stand: PurchaseStand; invoice: LedgerInvoice }> => {
  const { stand, purchase } = await dieAfterTheClaim();
  const { id: reference, amountCents } = purchase;
  const invoice = stand.payment.addInvoice(
    chargedInputOf(makeChargeInput({ reference, amountCents })),
    "PROCESSING",
  );

  return { stand, invoice };
};

const dieAfterTheIdIsStored = async () => {
  const dead = await dieAfterTheCall();

  await cleanupRaw.purchase.update({
    where: { id: dead.invoice.input.reference },
    data: { providerRef: dead.invoice.providerRef },
  });

  return dead;
};

const expectPaidOnce = async (stand: PurchaseStand): Promise<void> => {
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    currentPeriodStart: PERIOD_END,
    currentPeriodEnd: NEXT_PERIOD_END,
    nextChargeAt: null,
  });
  expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  expect(await listRenewalPayments(stand)).toHaveLength(1);
};

describe("a server that dies before the claim is written", () => {
  it("leaves nothing, and the next run charges", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    const refused = await refuseWrites({
      table: "app_purchases",
      column: "userId",
      value: stand.buyer.id,
    });

    try {
      expect((await runOf(stand)).charges).toMatchObject({ paid: 0, failed: 1 });
      expect(countCharges(stand)).toBe(0);
      expect(await listRenewals(stand)).toEqual([]);
    } finally {
      await refused.allow();
    }

    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);

    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });
});

describe("a server that dies after the claim and before the call", () => {
  it("asks the statement for a day, keeps the access and charges once after that", async () => {
    const { stand, purchase } = await dieAfterTheClaim();

    await runHourly(stand, HOURS_WITHOUT_AN_ANSWER);

    expect(countCharges(stand)).toBe(0);
    expect(stand.payment.countCalls("listPayments")).toBe(HOURS_WITHOUT_AN_ANSWER);
    expect(await listRenewals(stand)).toMatchObject([{ id: purchase.id, stage: "CLAIMED" }]);
    expect(isOpenAt(await readRow(stand), stand.clock.now())).toBe(true);

    await runHourly(stand, 1);

    expect((await listRenewals(stand))[0]).toMatchObject({
      id: purchase.id,
      stage: "CLOSED",
      failureCode: "NOT_FOUND",
    });

    await runHourly(stand, 1);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED" }, { stage: "PAID" }]);
    expect(await readRow(stand)).toMatchObject({
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});

describe("a server that dies after the call and before the invoice id is stored", () => {
  it("finds the payment in the statement in the next run", async () => {
    const { stand, invoice } = await dieAfterTheCall();

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, 1);

    await expectPaidOnce(stand);
    expect(countCharges(stand)).toBe(0);
  });

  it("applies the payment that a message tells of before any run", async () => {
    const { stand, invoice } = await dieAfterTheCall();

    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    await expectPaidOnce(stand);

    await runHourly(stand, 1);
    expect(countCharges(stand)).toBe(0);
  });

  it("opens the grace from the run that finds the decline", async () => {
    const { stand, invoice } = await dieAfterTheCall();

    failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
    await runHourly(stand, 1);

    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(stand.clock.now(), GRACE_MS),
    });
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a server that dies after the invoice id is stored", () => {
  it("reads the status in the next run and applies the payment", async () => {
    const { stand, invoice } = await dieAfterTheIdIsStored();

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, 1);

    await expectPaidOnce(stand);
    expect(countCharges(stand)).toBe(0);
    expect(stand.payment.countCalls("listPayments")).toBe(0);
  });

  it("applies in the next run the payment that the database refused to write", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    const refused = await refuseWrites({
      table: "app_transactions",
      column: "userId",
      value: stand.buyer.id,
    });

    try {
      await runOf(stand);

      expect(countCharges(stand)).toBe(1);
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED" }]);
    } finally {
      await refused.allow();
    }

    await runHourly(stand, 1);

    await expectPaidOnce(stand);
    expect(countCharges(stand)).toBe(1);
  });
});

describe("a server that dies after the payment is applied", () => {
  it("leaves nothing due", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    await runHourly(stand, 2);

    await expectPaidOnce(stand);
    expect(countCharges(stand)).toBe(1);
  });
});
