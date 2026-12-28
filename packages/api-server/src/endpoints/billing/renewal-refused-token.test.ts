import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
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
import { MS_PER_MINUTE } from "../../test/purchase-stand";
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

describe("a charge that Monobank refuses because of our token", () => {
  it.each(CONFIGURATION_REFUSALS)(
    "is due again after half an hour in the grace, which stays as it was, after %s",
    async (_name, toError) => {
      const { stand } = await createSubscriber(ids, { form: "in-grace" });
      const before = await readRow(stand);

      failCharges(stand, await toError());

      expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });

      const row = await readRow(stand);

      expect(row.nextChargeAt).toEqual(after(stand.clock.now(), HALF_AN_HOUR));
      expect(withoutPause(row)).toEqual(withoutPause(before));
    },
  );

  it.each(CONFIGURATION_REFUSALS)(
    "is due again after a day on an open row, after %s",
    async (_name, toError) => {
      const { stand } = await createSubscriber(ids);

      failCharges(stand, await toError());

      expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
      expect((await readRow(stand)).nextChargeAt).toEqual(after(stand.clock.now(), REPEAT_MS));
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
