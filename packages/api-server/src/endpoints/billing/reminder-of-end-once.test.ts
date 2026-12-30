import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { createNeighbour, readRow, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { IN_ELEVEN_DAYS, NOTICE_MS } from "../../test/upcoming-end-fixtures";

const ONE_OFF = {
  form: "running",
  endsAt: IN_ELEVEN_DAYS,
  subscription: { autoRenew: false, cardToken: null },
} as const;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createEnding = async (): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, ONE_OFF);

  subscriber.stand.clock.set(after(IN_ELEVEN_DAYS, -NOTICE_MS));

  return subscriber;
};

describe("two runs at once over one period that ends", () => {
  it("owe one reminder and send one email", async () => {
    const { stand } = await createEnding();
    const mail = createFakeEmail();

    await Promise.all([runOf(stand, mail), runOf(stand, mail)]);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["ENDS_SOON"]);
    expect(mail.sent).toHaveLength(1);
  });
});

describe("a reminder that the database refuses to write", () => {
  it("is one error, stops nobody and comes with the next run", async () => {
    const { stand, subscription } = await createEnding();
    const neighbour = await createNeighbour(ids, stand, ONE_OFF);
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "subscriptionId",
      value: subscription.id,
    });

    try {
      await runOf(stand);
      expect(await listOwedKinds(neighbour.buyer.id)).toEqual(["ENDS_SOON"]);
    } finally {
      await refusal.allow();
    }

    const failures = observers.linesOf("billing.subscription.notice_failed");

    expect(failures.map(({ level }) => level)).toEqual(["error"]);
    expect(textOf(failures)).toContain(subscription.id);

    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["ENDS_SOON"]);
    expect(await readRow(stand)).toEqual(subscription);
  });
});
