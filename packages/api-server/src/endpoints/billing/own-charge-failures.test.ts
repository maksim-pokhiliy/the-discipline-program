import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AppError, PaymentsUnavailableError, TimeoutError } from "@repo/errors";

import { createMonobankAdapter } from "../../infrastructure/payment";
import {
  captureAppError,
  makeAdapterConfig,
  makeChargeInput,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  CONFIGURATION_REFUSALS,
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  failCharges,
  failReads,
  listRenewalPayments,
  listRenewals,
  OUTAGES,
  payCharges,
  readRow,
  REJECTION,
  UNREADABLE_ANSWER,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createClosedCharges,
  createInGrace,
  PROCESSING_409,
  retry,
  retryOutcome,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import type { PurchaseStand } from "../../test/purchase-stand";
import { listPurchases } from "../../test/storefront-fixtures";

import { createBillingRetryApi } from "./own-charge";

const FOUR_DECLINES = Array.from({ length: 4 }, () => DECLINED_BY_BANK);
const NOT_THE_CARDS_CODE = "82";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const failedCall = ([name, toError]: [string, () => Promise<AppError>]): [
  string,
  (stand: PurchaseStand) => Promise<void>,
] => [name, async (stand) => failCharges(stand, await toError())];

const WITHOUT_AN_ANSWER: [name: string, setBank: (stand: PurchaseStand) => Promise<void>][] = [
  ...[...OUTAGES, UNREADABLE_ANSWER, REJECTION].map(failedCall),
  [
    "a charge that the bank still works on",
    async ({ payment }) => {
      payment.hooks.onCharge = async () => undefined;
    },
  ],
  [
    "a status that cannot be read",
    async (stand) => {
      payCharges(stand);
      failReads(stand, new TimeoutError("monobank did not answer in time"));
    },
  ],
];

describe("an own attempt that gets no answer", () => {
  it.each(WITHOUT_AN_ANSWER)(
    "is in progress, changes nothing of the row and lets no second one through: %s",
    async (_name, setBank) => {
      const { stand } = await createInGrace(ids);
      const before = withoutUpdatedAt(await readRow(stand));

      await setBank(stand);

      expect(await retry(stand)).toEqual({ outcome: "IN_PROGRESS" });
      expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED", startedBy: "ATHLETE" }]);
      expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
      expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
      expect(countCharges(stand)).toBe(1);
    },
  );
});

type Fault = {
  fault: string;
  told: { code: string; statusCode: number };
  isBankAsked: boolean;
  cause: (stand: PurchaseStand) => Promise<void>;
  repair?: (stand: PurchaseStand) => Promise<void>;
};

const UNAVAILABLE = { code: "PAYMENTS_UNAVAILABLE", statusCode: 503 };

const setCard = async (stand: PurchaseStand, cardToken: string | null): Promise<void> => {
  const { id } = await readRow(stand);

  await cleanupRaw.subscription.update({ where: { id }, data: { cardToken } });
};

const createUnreadableCard = (): Fault => {
  let readable: string | null = null;

  return {
    fault: "an unreadable card",
    told: UNAVAILABLE,
    isBankAsked: false,
    cause: async (stand) => {
      readable = (await readRow(stand)).cardToken;
      await setCard(stand, "not-an-encrypted-card");
    },
    repair: (stand) => setCard(stand, readable),
  };
};

const FAULTS: Fault[] = [
  ...CONFIGURATION_REFUSALS.map(([fault, toError]) => ({
    fault,
    told: UNAVAILABLE,
    isBankAsked: true,
    cause: async (stand: PurchaseStand) => failCharges(stand, await toError()),
  })),
  createUnreadableCard(),
  {
    fault: "an invalid request",
    told: { code: "INTERNAL_SERVER_ERROR", statusCode: 500 },
    isBankAsked: true,
    cause: async (stand) =>
      failCharges(
        stand,
        await captureAppError(
          createMonobankAdapter(makeAdapterConfig()).chargeStoredCard(
            makeChargeInput({ reference: "" }),
          ),
        ),
      ),
  },
  {
    fault: "a code of another cause",
    told: { code: "BAD_GATEWAY", statusCode: 502 },
    isBankAsked: true,
    cause: async (stand) => declineCharges(stand, NOT_THE_CARDS_CODE),
  },
];

describe("an own attempt that fails for a reason that is not the card", () => {
  it.each(FAULTS)(
    "says so, moves no date and leaves the fifth attempt after four declines: $fault",
    async ({ told, isBankAsked, cause, repair }) => {
      const { stand } = await createInGrace(ids);

      await createClosedCharges(stand, FOUR_DECLINES);
      await cause(stand);

      const before = withoutUpdatedAt(await readRow(stand));

      expect(await retryOutcome(stand)).toMatchObject({ kind: "refused", ...told });
      expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
      expect(countCharges(stand)).toBe(isBankAsked ? 1 : 0);
      expect((await listRenewals(stand)).at(-1)).toMatchObject({ stage: "CLOSED" });
      expect(await listOwedKinds(stand.buyer.id)).toEqual([]);

      await repair?.(stand);
      stand.payment.hooks.beforeCharge = undefined;
      payCharges(stand);

      expect(await retry(stand)).toEqual({ outcome: "PAID" });
      expect(await listRenewalPayments(stand)).toHaveLength(1);
    },
  );
});

describe("an own attempt without the variables of Monobank", () => {
  it("is told that payments are unavailable and writes nothing", async () => {
    const { stand, subscription } = await createInGrace(ids);
    const before = await listPurchases(stand.buyer.id);
    const { retry: retryWithoutBank } = createBillingRetryApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      now: stand.clock.now,
    });

    expect(await outcomeOf(retryWithoutBank(stand.buyer.id, subscription.id))).toMatchObject({
      kind: "refused",
      ...UNAVAILABLE,
    });
    expect(await listPurchases(stand.buyer.id)).toEqual(before);
    expect(await readRow(stand)).toEqual(subscription);
  });
});
