import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  listRenewals,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after, createSubscriber, GRACE_MS, REPEAT_MS } from "../../test/renewal-fixtures";

const HOURS_WITHOUT_AN_ANSWER = 23;
const RUNS_BEFORE_THE_REPEAT = 22;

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

const openGraceBySecondCharge = async (): Promise<{ stand: PurchaseStand; declinedAt: Date }> => {
  const { stand } = await createSubscriber(ids);

  loseCharges(stand);
  await runOf(stand);
  await runHourly(stand, HOURS_WITHOUT_AN_ANSWER);
  expect(countCharges(stand)).toBe(1);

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
