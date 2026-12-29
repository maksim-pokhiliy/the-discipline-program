import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  jsonResponse,
  makeChargeReply,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  answerChargesWith,
  CONFIGURATION_REFUSALS,
  countCharges,
  failCharges,
  listRenewals,
  payCharges,
  readRow,
  renew,
  runHourly,
  runOf,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";
import { after, createSubscriber, REPEAT_MS } from "../../test/renewal-fixtures";

const HALF_AN_HOUR = 30 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Fault = {
  fault: string;
  code: string;
  options?: Parameters<typeof createSubscriber>[1];
  arrange: (stand: PurchaseStand) => Promise<void>;
};

const FAULTS: Fault[] = [
  ...CONFIGURATION_REFUSALS.map(([fault, toError]) => ({
    fault,
    code: fault.replace("a ", "HTTP_"),
    arrange: async (stand: PurchaseStand) => failCharges(stand, await toError()),
  })),
  {
    fault: "a card we cannot decrypt",
    code: "CARD_UNREADABLE",
    options: { subscription: { cardToken: "no-cipher" } },
    arrange: async (stand) => payCharges(stand),
  },
  {
    fault: "a request our schema refuses",
    code: "REQUEST_INVALID",
    options: { onSale: { product: { title: "" } } },
    arrange: async (stand) =>
      answerChargesWith(stand, async () => jsonResponse(200, makeChargeReply())),
  },
];

describe("a charge that our own fault closed", () => {
  it.each(FAULTS)(
    "is due again after half an hour in the grace, which stays as it was, after $fault",
    async ({ code, options, arrange }) => {
      const { stand } = await createSubscriber(ids, { ...options, form: "in-grace" });
      const before = await readRow(stand);

      await arrange(stand);

      expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED", failureCode: code }]);

      const row = await readRow(stand);

      expect(row.nextChargeAt).toEqual(after(stand.clock.now(), HALF_AN_HOUR));
      expect(withoutPause(row)).toEqual(withoutPause(before));
    },
  );

  it.each(FAULTS)(
    "is due again after a day on an open row, after $fault",
    async ({ options, arrange }) => {
      const { stand } = await createSubscriber(ids, options);

      await arrange(stand);

      expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
      expect((await readRow(stand)).nextChargeAt).toEqual(after(stand.clock.now(), REPEAT_MS));
    },
  );

  it.each(CONFIGURATION_REFUSALS)(
    "stays claimed when the row cannot be written with it, after %s",
    async (_name, toError) => {
      const { stand } = await createSubscriber(ids, { form: "in-grace" });
      const error = await toError();
      const refusals: RefusedWrites[] = [];

      stand.payment.hooks.beforeCharge = async () => {
        refusals.push(
          await refuseWrites({
            table: "app_subscriptions",
            column: "userId",
            value: stand.buyer.id,
          }),
        );

        throw error;
      };

      try {
        await Promise.allSettled([renew(stand)]);
      } finally {
        await Promise.all(refusals.map(({ allow }) => allow()));
      }

      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED" }]);
    },
  );

  it.each(CONFIGURATION_REFUSALS)(
    "does not use up the repeat of the grace: the next run makes it, after %s",
    async (name, toError) => {
      const { stand } = await createSubscriber(ids, { form: "in-grace" });
      const owedFrom = (await readRow(stand)).currentPeriodEnd;

      failCharges(stand, await toError());
      await runOf(stand);
      stand.payment.hooks.beforeCharge = undefined;
      payCharges(stand);
      await runHourly(stand, 1);

      expect(await listRenewals(stand)).toMatchObject([
        { stage: "CLOSED", failureCode: name.replace("a ", "HTTP_") },
        { stage: "PAID" },
      ]);
      expect(countCharges(stand)).toBe(2);
      expect(await readRow(stand)).toMatchObject({
        status: "ACTIVE",
        currentPeriodStart: owedFrom,
        graceEndsAt: null,
      });
    },
  );
});
