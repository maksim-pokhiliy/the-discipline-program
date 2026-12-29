import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { failReadsOf, FAULTS, linesNaming } from "../../test/billing-fault-fixtures";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  createUnansweredCharge,
  errorEventsOf,
  failCharges,
  failReads,
  REJECTION,
  runOf,
} from "../../test/billing-run-fixtures";
import { type AppliedPurchase } from "../../test/payment-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { createRenewingSubscription, createSubscriber } from "../../test/renewal-fixtures";

const RUN_EVENTS = {
  OUTAGE: "billing.run.provider_unavailable",
  REFUSED: "billing.run.provider_refused",
};

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createRunningPayment = async (stand: PurchaseStand): Promise<AppliedPurchase> =>
  createRenewingSubscription(
    { ...stand, buyer: await createTrackedBuyer(ids) },
    { form: "running" },
  );

const MET_BY = [
  {
    list: "a question",
    create: async () => (await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR })).stand,
  },
  { list: "a charge", create: async () => (await createSubscriber(ids)).stand },
];

const TOLD = MET_BY.flatMap((met) =>
  FAULTS.filter(({ stoppedBy }) => met.list === "a question" || stoppedBy === "OUTAGE").map(
    (fault) => ({ ...met, ...fault }),
  ),
);

describe("the refund checks after a fault that the run tells of", () => {
  it.each(TOLD)(
    "say nothing more than a warning when they meet it too: $list, $fault",
    async ({ create, stoppedBy, toError }) => {
      const stand = await create();
      const error = await toError();
      const running = [await createRunningPayment(stand), await createRunningPayment(stand)];

      failReads(stand, error);
      failCharges(stand, error);
      await runOf(stand);

      expect(errorEventsOf(observers)).toEqual([RUN_EVENTS[stoppedBy]]);

      for (const { purchase } of running) {
        expect(linesNaming(observers, "warn", purchase.id)).toHaveLength(1);
      }
    },
  );

  it.each(TOLD)(
    "still tell of a payment whose check is rejected: $list, $fault",
    async ({ create, toError }) => {
      const stand = await create();
      const fault = await toError();
      const { purchase, invoice } = await createRunningPayment(stand);
      const rejection = await REJECTION[1]();

      failCharges(stand, fault);
      failReadsOf(stand, invoice, rejection);

      const { beforeFetch } = stand.payment.hooks;

      stand.payment.hooks.beforeFetch = async (asked, index) => {
        await beforeFetch?.(asked, index);

        throw fault;
      };
      await runOf(stand);

      expect(linesNaming(observers, "error", purchase.id)).toHaveLength(1);
      expect(linesNaming(observers, "error", purchase.id)[0]).toContain("billing.recovery.failed");
    },
  );
});
