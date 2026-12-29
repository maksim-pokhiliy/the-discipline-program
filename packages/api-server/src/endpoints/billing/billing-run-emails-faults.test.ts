import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  createNeighbour,
  DECLINED_BY_BANK,
  errorEventsOf,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import {
  createFakeEmail,
  type EmailAnswer,
  failedWith,
  type FakeEmail,
  NOT_CONFIGURED,
  SENT,
} from "../../test/fake-email";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  type OwedEmail,
  readEmail,
} from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";
import { createSubscriber } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();
const refusals: RefusedWrites[] = [];

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(refusals.splice(0).map((refusal) => refusal.allow()));
  await cleanupBillingFixtures(ids);
});

type Work = { paid: PurchaseStand; declined: PurchaseStand; ended: PurchaseStand };

const createWork = async (): Promise<Work> => {
  const { stand: paid } = await createSubscriber(ids);
  const declined = await createNeighbour(ids, paid);
  const ended = await createNeighbour(ids, paid, {
    subscription: { autoRenew: false, cardToken: null },
  });

  paid.payment.hooks.onCharge = async (invoice) =>
    invoice.input.basketLine.code === paid.onSale.product.id
      ? payInvoice(invoice, paid.clock.now())
      : failInvoice(invoice, paid.clock.now(), DECLINED_BY_BANK);

  return { paid, declined, ended };
};

const expectWorkDone = async ({ paid, declined, ended }: Work, mail: FakeEmail): Promise<void> => {
  expect(await runOf(paid, mail)).toMatchObject({
    isPaymentsAvailable: true,
    ended: 1,
    charges: {
      done: 2,
      paid: 1,
      declined: 1,
      notTaken: 0,
      unanswered: 0,
      failed: 0,
      stoppedBy: null,
    },
  });
  expect(await readRow(paid)).toMatchObject({ status: "ACTIVE", nextChargeAt: null });
  expect(await readRow(declined)).toMatchObject({ status: "PAST_DUE" });
  expect(await readRow(ended)).toMatchObject({ status: "EXPIRED" });
};

const expectSentByNextRun = async (
  { paid }: Work,
  mail: FakeEmail,
  owed: OwedEmail[],
): Promise<void> => {
  mail.sent.length = 0;
  mail.answerAlways(SENT);
  paid.clock.advance(MS_PER_HOUR);
  await runOf(paid, mail);

  for (const key of keysOf(owed)) {
    expect(keysSentBy(mail).filter((sent) => sent === key)).toEqual([key]);
  }

  expect(await Promise.all(owed.map(readEmail))).toMatchObject(
    owed.map(() => ({ outcome: "SENT" })),
  );
};

const FAULTS: [name: string, toAnswer: (work: Work) => EmailAnswer][] = [
  ["is down", () => failedWith(null, "application_error")],
  ["answers 500", () => failedWith(500, "internal_server_error")],
  ["is refused", () => failedWith(401, "missing_api_key")],
  ["is not configured", () => NOT_CONFIGURED],
  [
    "is slow and never answers",
    ({ paid }) =>
      () => {
        paid.clock.advance(10 * MS_PER_SECOND);

        return failedWith(null, "timeout");
      },
  ],
  [
    "throws",
    () => async () => {
      throw new Error("synthetic failure of the sender");
    },
  ],
];

describe("a run whose sender fails", () => {
  it.each(FAULTS)(
    "charges and ends as with a sound one, answers its report, and the next run sends: %s",
    async (_name, toAnswer) => {
      const work = await createWork();
      const owed = await createOwedCrowd(ids, 4);
      const mail = createFakeEmail();

      mail.answerAlways(toAnswer(work));
      await expectWorkDone(work, mail);

      expect(mail.sent.length).toBeGreaterThan(0);
      await expectSentByNextRun(work, mail, owed);
    },
  );
});

describe("a run whose email step breaks off", () => {
  it("charges and ends all the same, answers its report and says so once", async () => {
    const work = await createWork();
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "id",
      value: owed.email.id,
    });

    refusals.push(refusal);
    await expectWorkDone(work, mail);

    expect(await refusal.countRefused()).toBeGreaterThan(0);
    expect(errorEventsOf(observers)).toEqual(["billing.email.failed"]);
    expect(keysSentBy(mail)).not.toContain(owed.email.eventKey);

    await refusal.allow();
    await expectSentByNextRun(work, mail, [owed]);
  });
});
