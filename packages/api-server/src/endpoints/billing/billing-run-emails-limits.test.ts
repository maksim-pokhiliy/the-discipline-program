import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createNeighbour, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail, type FakeEmail, SENT } from "../../test/fake-email";
import { payInvoice } from "../../test/fake-payment";
import { createOwedCrowd, keysOf, keysSentBy, readEmail } from "../../test/owed-email-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_SECOND,
  type PurchaseStand,
} from "../../test/purchase-stand";

const EMAILS_LAST_MS = 60 * MS_PER_SECOND;
const NO_START_AFTER_MS = 270 * MS_PER_SECOND;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const takeEachTime = (mail: FakeEmail, { clock }: PurchaseStand, ms: number): void => {
  mail.answerAlways(() => {
    clock.advance(ms);

    return SENT;
  });
};

const createStandWithSlowCharge = async (ms: number): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  await createNeighbour(ids, stand);
  stand.payment.hooks.onCharge = async (invoice) => {
    stand.clock.advance(ms);
    payInvoice(invoice, stand.clock.now());
  };

  return stand;
};

describe("the time of a run's emails", () => {
  it.each([
    { ms: EMAILS_LAST_MS - 1, started: 2 },
    { ms: EMAILS_LAST_MS, started: 1 },
  ])("lets $started emails start when each takes $ms ms", async ({ ms, started }) => {
    const stand = await createPurchaseStand(ids);
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();

    takeEachTime(mail, stand, ms);

    expect((await runOf(stand, mail)).emails).toEqual({
      done: started,
      failed: 0,
      stoppedBy: "TIME",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, started)));
  });

  it("is counted from the first email, so that slow charges take nothing of it", async () => {
    const stand = await createStandWithSlowCharge(120 * MS_PER_SECOND);
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();

    takeEachTime(mail, stand, 25 * MS_PER_SECOND);
    await runOf(stand, mail);

    expect(keysSentBy(mail)).toEqual(keysOf(crowd));
  });
});

describe("the last second in which a run starts an email", () => {
  it.each([
    { ms: NO_START_AFTER_MS - 1, started: 1 },
    { ms: NO_START_AFTER_MS + 1, started: 0 },
  ])("a charge of $ms ms leaves $started", async ({ ms, started }) => {
    const stand = await createStandWithSlowCharge(ms);
    const crowd = await createOwedCrowd(ids, 2);
    const mail = createFakeEmail();

    takeEachTime(mail, stand, 10 * MS_PER_SECOND);

    const report = await runOf(stand, mail);

    expect(report.charges).toMatchObject({ paid: 1 });
    expect(report.emails).toEqual({ done: started, failed: 0, stoppedBy: "TIME" });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, started)));
    expect(
      (await Promise.all(crowd.slice(started).map(readEmail))).filter(
        ({ attempts, settledAt }) => attempts > 0 || settledAt !== null,
      ),
    ).toEqual([]);

    mail.sent.length = 0;
    mail.answerAlways(SENT);
    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand, mail);
    expect(keysSentBy(mail)).toEqual(expect.arrayContaining(keysOf(crowd.slice(started))));
  });
});
