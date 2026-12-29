import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type PaymentPort } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createUnansweredCharge,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  REJECTION,
  runHourly,
  runOf,
  UNREADABLE_ANSWER,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { CHARGE_LIFE_MS, NEXT_PERIOD_END, PERIOD_END } from "../../test/renewal-fixtures";

type Statement = Awaited<ReturnType<PaymentPort["listPayments"]>>;

const HOURS_OF_A_DAY = 24;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const throwing =
  ([, toError]: typeof REJECTION) =>
  async (): Promise<Statement> => {
    throw await toError();
  };

const ANSWERS: [name: string, answer: () => Promise<Statement>][] = [
  ["holds nothing", async () => []],
  [
    "holds an item without a reference",
    async () => [{ providerRef: "test-invoice-of-nobody", reference: null }],
  ],
  ["is rejected", throwing(REJECTION)],
  ["cannot be read", throwing(UNREADABLE_ANSWER)],
];

describe("a charge a day old whose invoice id arrives while its statement is read", () => {
  it.each(ANSWERS)(
    "is not given up and is applied once when the statement %s",
    async (_name, answer) => {
      const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
        ageMs: CHARGE_LIFE_MS,
        isRefStored: false,
      });

      payInvoice(invoice, PERIOD_END);
      payCharges(stand);
      stand.payment.hooks.onList = async () => {
        await cleanupRaw.purchase.update({
          where: { id: purchase.id },
          data: { providerRef: invoice.providerRef },
        });

        return answer();
      };
      await runOf(stand);

      expect(stand.payment.countCalls("listPayments")).toBe(1);

      const [charge, ...others] = await listRenewals(stand);

      expect(others).toEqual([]);
      expect(["CLAIMED", "PAID"]).toContain(charge?.stage);
      expect(charge).toMatchObject({ providerRef: invoice.providerRef, failureCode: null });

      await runHourly(stand, HOURS_OF_A_DAY);

      expect(await listRenewals(stand)).toMatchObject([{ id: purchase.id, stage: "PAID" }]);
      expect(await listRenewalPayments(stand)).toHaveLength(1);
      expect(countCharges(stand)).toBe(0);
      expect(await readRow(stand)).toMatchObject({
        status: "ACTIVE",
        currentPeriodStart: PERIOD_END,
        currentPeriodEnd: NEXT_PERIOD_END,
      });
    },
  );
});
