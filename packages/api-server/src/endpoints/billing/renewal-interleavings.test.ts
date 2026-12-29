import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  renew,
  runHourly,
} from "../../test/billing-run-fixtures";
import { type Outcome, outcomeOf } from "../../test/concurrency";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_MINUTE, openPage, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const HOURS_OF_THE_GRACE = 48;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand): Promise<Outcome<unknown>> =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

describe("a charge and a start of the same athlete", () => {
  it("refuses the start while the charge is at Monobank, and the charge is paid", async () => {
    const { stand } = await createSubscriber(ids, { form: "in-grace" });
    const starts: Outcome<unknown>[] = [];

    stand.payment.hooks.onCharge = async (invoice) => {
      starts.push(await start(stand));
      payInvoice(invoice, stand.clock.now());
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(starts).toMatchObject([
      { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 },
    ]);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });

  it("sells the owed period by hand once the charge is declined", async () => {
    const { stand } = await createSubscriber(ids);

    declineCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await start(stand)).toMatchObject({ kind: "answered" });
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });
});

describe("an open page of the athlete in the grace", () => {
  const openPageInGrace = async () => {
    const { stand } = await createSubscriber(ids, { form: "in-grace" });
    const page = await openPage(stand);

    payCharges(stand);

    return { stand, page, endBefore: (await readRow(stand)).currentPeriodEnd };
  };

  it("stands in the way of the charge", async () => {
    const { stand } = await openPageInGrace();

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "IN_THE_WAY" });
    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toEqual([]);
  });

  it.each([
    ["the message arrives", true],
    ["the message is lost", false],
  ])("is paid once for the owed period when %s", async (_name, isTold) => {
    const { stand, page, endBefore } = await openPageInGrace();

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "IN_THE_WAY" });
    payInvoice(page.invoice, stand.clock.now());

    if (isTold) {
      await stand.webhook.receive(stand.payment.tell(page.invoice));
    }

    await runHourly(stand, HOURS_OF_THE_GRACE);

    expect(countCharges(stand)).toBe(0);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: endBefore,
      graceEndsAt: null,
    });
    expect((await listTransactions(stand.buyer.id)).map(({ kind }) => kind)).toEqual([
      "INITIAL",
      "ONE_OFF",
    ]);
  });

  it("gives way to one charge after it died unpaid", async () => {
    const { stand, page } = await openPageInGrace();

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "IN_THE_WAY" });
    page.invoice.status = "EXPIRED";
    await runHourly(stand, 3);

    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(countCharges(stand)).toBe(1);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});

describe("a charge and the message about it", () => {
  it("is applied once when the message comes before the reply", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(invoice));
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(await readRow(stand)).toMatchObject({ currentPeriodEnd: NEXT_PERIOD_END });
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  });

  it("is applied once when the message comes after the reply", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });

    const invoice = stand.payment.invoiceFor((await listRenewals(stand))[0]?.id ?? "");
    const row = await readRow(stand);

    stand.clock.advance(MS_PER_MINUTE);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await listRenewalPayments(stand)).toHaveLength(1);
    expect(await readRow(stand)).toEqual(row);
  });

  it("opens one grace, counted from the message, when the message tells of the decline first", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
      await stand.webhook.receive(stand.payment.tell(invoice));
      stand.clock.advance(MS_PER_MINUTE);
    };

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(PERIOD_END, GRACE_MS),
    });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
  });
});
