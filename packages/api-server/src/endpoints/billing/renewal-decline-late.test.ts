import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  errorOfReply,
  listRenewals,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after, createSubscriber, GRACE_MS, REPEAT_MS } from "../../test/renewal-fixtures";

const HOURS_WITHOUT_AN_ANSWER = 23;
const RUNS_BEFORE_THE_REPEAT = 22;
const RUNS_OF_THE_FIRST_DAY = 23;
const RUNS_TO_THE_END_OF_THE_GRACE = 23;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const loseCharges = ({ payment }: PurchaseStand): void => {
  payment.hooks.onList = async () => [];
  payment.hooks.onCharge = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };
};

const createWithLostCharge = async (): Promise<PurchaseStand> => {
  const { stand } = await createSubscriber(ids);

  loseCharges(stand);
  await runOf(stand);
  await runHourly(stand, HOURS_WITHOUT_AN_ANSWER);
  expect(countCharges(stand)).toBe(1);

  return stand;
};

const openGraceBySecondCharge = async (): Promise<{ stand: PurchaseStand; declinedAt: Date }> => {
  const stand = await createWithLostCharge();

  declineCharges(stand);
  await runHourly(stand, 1);

  return { stand, declinedAt: stand.clock.now() };
};

const tellOfFirstDecline = async (stand: PurchaseStand): Promise<void> => {
  const [first] = await listRenewals(stand);
  const invoice = stand.payment.invoiceFor(first?.id ?? "");

  failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
  await stand.webhook.receive(stand.payment.tell(invoice));
};

describe("a charge closed as not found whose decline is told in the grace of the next one", () => {
  it("owes no last day; the declined repeat owes it, once", async () => {
    const { stand, declinedAt } = await openGraceBySecondCharge();
    const graceEndsAt = after(declinedAt, GRACE_MS);

    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "NOT_FOUND" },
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", graceEndsAt });

    stand.clock.advance(MS_PER_HOUR);
    await tellOfFirstDecline(stand);

    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CHARGE_FAILED"]);

    await runHourly(stand, RUNS_BEFORE_THE_REPEAT);

    expect(countCharges(stand)).toBe(2);
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CHARGE_FAILED"]);

    await runHourly(stand, 2);

    expect(countCharges(stand)).toBe(3);
    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "CHARGE_FAILED", createdAt: declinedAt },
      { kind: "LAST_DAY", createdAt: after(declinedAt, REPEAT_MS), facts: { graceEndsAt } },
    ]);
  });
});

describe("a charge refused by the bank's door after a decline told meanwhile opened the grace", () => {
  it.each([
    ["at the instant it was made, 401", 0, 401],
    ["a minute later, 401", MS_PER_MINUTE, 401],
    ["a minute later, 403", MS_PER_MINUTE, 403],
  ])(
    "leaves the repeat a day after that decline, once, and the last day with it: %s",
    async (_name, toldAfterMs, status) => {
      const stand = await createWithLostCharge();
      const refusal = await errorOfReply(status);

      stand.payment.hooks.onCharge = undefined;
      stand.payment.hooks.beforeCharge = async () => {
        stand.clock.advance(toldAfterMs);
        await tellOfFirstDecline(stand);

        throw refusal;
      };
      await runHourly(stand, 1);

      const declinedAt = stand.clock.now();
      const graceEndsAt = after(declinedAt, GRACE_MS);

      expect(await listRenewals(stand)).toMatchObject([
        { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
        { stage: "CLOSED", failureCode: `HTTP_${status}` },
      ]);

      stand.payment.hooks.beforeCharge = undefined;
      declineCharges(stand);
      await runHourly(stand, RUNS_OF_THE_FIRST_DAY);

      expect(countCharges(stand)).toBe(2);
      expect(await listOwedKinds(stand.buyer.id)).toEqual(["CHARGE_FAILED"]);

      await runHourly(stand, 1);

      expect(countCharges(stand)).toBe(3);

      await runHourly(stand, RUNS_TO_THE_END_OF_THE_GRACE);

      expect(countCharges(stand)).toBe(3);
      expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", graceEndsAt });
      expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
        { kind: "CHARGE_FAILED", createdAt: declinedAt },
        { kind: "LAST_DAY", createdAt: after(declinedAt, REPEAT_MS), facts: { graceEndsAt } },
      ]);
    },
  );
});
