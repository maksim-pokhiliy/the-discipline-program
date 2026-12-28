import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { InternalServerError, TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

const RECOVERY_FAILED = "billing.recovery.failed";
const PROCESSING = { kind: "refused", code: "PAYMENT_PROCESSING", statusCode: 409 };
const NOT_FOR_SALE = { kind: "refused", code: "NOT_FOR_SALE", statusCode: 409 };

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type Trouble = (stand: PurchaseStand, page: InvoicedPurchase) => void;
type Pages = { stand: PurchaseStand; troubled: InvoicedPurchase; other: InvoicedPurchase };

const rejectItsRead: Trouble = ({ payment }, { invoice }) => {
  payment.hooks.beforeFetch = async (read) => {
    if (read === invoice) {
      throw new InternalServerError("monobank rejected the request");
    }
  };
};

const leaveItBeingPaid: Trouble = (_stand, { invoice }) => {
  invoice.status = "PROCESSING";
};

const payAnotherAmount: Trouble = (_stand, { invoice }) => {
  payInvoice(invoice, PAID_AT);
  invoice.facts = { ...invoice.facts, amountCents: invoice.input.amountCents + 1 };
};

const TROUBLES: [name: string, trouble: Trouble][] = [
  ["whose read is rejected", rejectItsRead],
  ["that is being paid", leaveItBeingPaid],
  ["that does not match its invoice", payAnotherAmount],
];

const SIDES = ["older", "younger"] as const;

const troubledOnBothSides = TROUBLES.flatMap(([name, trouble]) =>
  SIDES.map((side): [(typeof SIDES)[number], string, Trouble] => [side, name, trouble]),
);

const createPages = async (trouble: Trouble, side: (typeof SIDES)[number]): Promise<Pages> => {
  const stand = await createPurchaseStand(ids);
  const older = await createInvoicedPurchase(stand);

  stand.clock.advance(MS_PER_MINUTE);

  const younger = await createInvoicedPurchase(stand);
  const [troubled, other] = side === "older" ? [older, younger] : [younger, older];

  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
  trouble(stand, troubled);

  return { stand, troubled, other };
};

const withdrawPrice = async ({ onSale }: PurchaseStand): Promise<void> => {
  await cleanupRaw.price.update({ where: { id: onSale.price.id }, data: { isActive: false } });
};

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const failEveryRead = ({ payment }: PurchaseStand): void => {
  payment.hooks.beforeFetch = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };
};

const expectApplied = async (
  { buyer }: PurchaseStand,
  { purchase }: InvoicedPurchase,
): Promise<void> => {
  expect(await readPurchase(purchase.id)).toMatchObject({
    stage: "PAID",
    deliveredAt: expect.any(Date),
  });
  expect(await listTransactions(buyer.id)).toHaveLength(1);
  expect(await listLiveEnrollments(buyer.id)).toHaveLength(1);
};

describe("two pages of his in the way of a start", () => {
  it.each(troubledOnBothSides)(
    "the paid one is applied though the %s one is one %s",
    async (side, _name, trouble) => {
      const { stand, other } = await createPages(trouble, side);

      payInvoice(other.invoice, PAID_AT);

      expect(await start(stand)).toMatchObject({ kind: "refused" });
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
      await expectApplied(stand, other);
    },
  );

  it("answer that a payment is processed when one is paid and the other is being paid", async () => {
    const { stand, other } = await createPages(leaveItBeingPaid, "older");

    payInvoice(other.invoice, PAID_AT);

    expect(await start(stand)).toMatchObject(PROCESSING);
    await expectApplied(stand, other);
  });

  it("answer the rejected read of one, reported with its id, when the other is over", async () => {
    const { stand, troubled, other } = await createPages(rejectItsRead, "older");
    const { linesOf } = observeBilling();

    other.invoice.status = "EXPIRED";

    expect(await start(stand)).toMatchObject({
      kind: "refused",
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
    });
    expect(await readPurchase(other.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
    expect(textOf(linesOf(RECOVERY_FAILED))).toContain(troubled.purchase.id);
  });

  it("are read no further than the first outage, which is the answer and is reported", async () => {
    const { stand, troubled, other } = await createPages(failEveryRead, "older");
    const { linesOf } = observeBilling();

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "TIMEOUT", statusCode: 504 });
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);

    const read = [troubled, other].find(
      ({ invoice }) => invoice.providerRef === stand.payment.calls[0]?.subject,
    );

    expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
    expect(textOf(linesOf(RECOVERY_FAILED))).toContain(read?.purchase.id);
  });
});

describe("two pages of his in the way of a start that the rules of the sale refuse", () => {
  it.each(troubledOnBothSides)(
    "the paid one is applied and answered though the %s one is one %s",
    async (side, _name, trouble) => {
      const { stand, other } = await createPages(trouble, side);

      payInvoice(other.invoice, PAID_AT);
      await withdrawPrice(stand);

      expect(await start(stand)).toMatchObject(PROCESSING);
      await expectApplied(stand, other);
    },
  );

  it.each(SIDES)(
    "the payable one is removed though the %s one is being paid, which is the answer",
    async (side) => {
      const { stand, other } = await createPages(leaveItBeingPaid, side);

      await withdrawPrice(stand);

      expect(await start(stand)).toMatchObject(PROCESSING);
      expect(other.invoice.status).toBe("EXPIRED");
      expect(await readPurchase(other.purchase.id)).toMatchObject({ stage: "CLOSED" });
    },
  );

  it.each(SIDES)(
    "the payable one is removed though the read of the %s one is rejected, and the refusal stands",
    async (side) => {
      const { stand, troubled, other } = await createPages(rejectItsRead, side);
      const { linesOf } = observeBilling();

      await withdrawPrice(stand);

      expect(await start(stand)).toMatchObject(NOT_FOR_SALE);
      expect(other.invoice.status).toBe("EXPIRED");
      expect(linesOf(RECOVERY_FAILED)).toHaveLength(1);
      expect(textOf(linesOf(RECOVERY_FAILED))).toContain(troubled.purchase.id);
    },
  );

  it("are read no further than the first outage, and the refusal stands", async () => {
    const { stand } = await createPages(failEveryRead, "older");

    await withdrawPrice(stand);

    expect(await start(stand)).toMatchObject(NOT_FOR_SALE);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
  });
});
