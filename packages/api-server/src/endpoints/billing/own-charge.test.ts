import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChargeStoredCardInput } from "../../infrastructure/payment";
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
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createInGrace,
  GRACE_OPENED_AT,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
  retry,
  RETURN_ADDRESS,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { CARD_TOKEN } from "../../test/payment-fixtures";

const RAISED_CENTS = 175_000;
const HOURS_OF_THE_GRACE = 48;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("an own attempt in the grace", () => {
  it("asks the bank once, as the athlete's, for the sold amount and with his way back", async () => {
    const { stand } = await createInGrace(ids);
    const { product, price } = stand.onSale;
    const inputs: ChargeStoredCardInput[] = [];

    await cleanupRaw.price.update({
      where: { id: price.id },
      data: { amountCents: RAISED_CENTS },
    });
    payCharges(stand);
    stand.payment.hooks.beforeCharge = async (input) => {
      inputs.push(input);
    };
    await retry(stand);

    const [record] = await listRenewals(stand);

    expect(inputs).toEqual([
      {
        cardToken: CARD_TOKEN,
        amountCents: price.amountCents,
        currency: "UAH",
        reference: record?.id,
        description: `${product.title}, 4 weeks`,
        basketLine: { name: product.title, code: product.id },
        webhookUrl: new URL("/api/billing/monobank/webhook", RETURN_ADDRESS).toString(),
        customerReturnUrl: RETURN_ADDRESS,
      },
    ]);
    expect(record).toMatchObject({
      startedBy: "ATHLETE",
      amountCents: price.amountCents,
      priceId: price.id,
      autoRenew: true,
      createdAt: stand.clock.now(),
    });
  });

  it("that is paid buys the owed period, and no automatic repeat follows", async () => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: GRACE_OPENED_AT,
      currentPeriodEnd: PAID_ONWARDS_TO,
      graceEndsAt: null,
      nextChargeAt: null,
      cardToken: expect.any(String),
    });
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["RENEWED"]);

    await runHourly(stand, HOURS_OF_THE_GRACE);

    expect(countCharges(stand)).toBe(1);
    expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
      { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
    ]);
  });

  it.each([
    ["with a code of the card", DECLINED_BY_BANK],
    ["without a code", null],
  ])(
    "that is declined %s moves no date, writes no email and leaves the automatic repeat",
    async (_name, code) => {
      const { stand } = await createInGrace(ids);
      const before = withoutUpdatedAt(await readRow(stand));

      declineCharges(stand, code);

      expect(await retry(stand)).toEqual({ outcome: "DECLINED" });
      expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED" }]);
      expect(await listOwedKinds(stand.buyer.id)).toEqual([]);

      payCharges(stand);
      stand.clock.set(new Date(REPEAT_AT.getTime() - 1));
      await runOf(stand);
      expect(countCharges(stand)).toBe(1);

      stand.clock.set(REPEAT_AT);
      await runOf(stand);
      expect(countCharges(stand)).toBe(2);
      expect(await listRenewalPayments(stand)).toHaveLength(1);
    },
  );

  it("is paid when the bank sends its page beside a payment that succeeded", async () => {
    const { stand } = await createInGrace(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());

      return { challengeUrl: invoice.pageUrl };
    };

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});
