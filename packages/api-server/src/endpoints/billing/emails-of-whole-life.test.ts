import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { declineCharges, payCharges, readRow } from "../../test/billing-run-fixtures";
import { createFakeEmail, type FakeEmail } from "../../test/fake-email";
import { payInvoice } from "../../test/fake-payment";
import { listOwedEmails } from "../../test/owed-email-reads";
import { storedCardOf } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, GRACE_MS, REPEAT_MS } from "../../test/renewal-fixtures";
import { NOTICE_MS, runAt } from "../../test/upcoming-end-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const buy = async (autoRenew: boolean) => {
  const stand = await createPurchaseStand(ids);
  const { invoice } = await openPage(stand, autoRenew);

  payInvoice(invoice, stand.clock.now(), autoRenew ? storedCardOf(stand.buyer.id) : null);
  await stand.webhook.receive(stand.payment.tell(invoice));

  return { stand, mail: createFakeEmail() };
};

const runTwiceAt = async (stand: PurchaseStand, instant: Date, mail: FakeEmail): Promise<void> => {
  await runAt(stand, instant, mail);
  await runAt(stand, after(instant, MS_PER_HOUR), mail);
};

const endOf = async (stand: PurchaseStand): Promise<Date> =>
  (await readRow(stand)).currentPeriodEnd;

const expectSent = async (
  { buyer, onSale }: PurchaseStand,
  mail: FakeEmail,
  subjects: string[],
): Promise<void> => {
  expect(mail.sent.map(({ email }) => email.subject)).toEqual(
    subjects.map((subject) => `${subject}: ${onSale.product.title}`),
  );
  expect(mail.sent.map(({ to }) => to.email)).toEqual(subjects.map(() => buyer.email));
  expect(mail.sent.map(({ idempotencyKey }) => idempotencyKey)).toEqual(
    (await listOwedEmails(buyer.id)).map(({ eventKey }) => eventKey),
  );
};

describe("the emails of one subscription, given to the sender by its runs", () => {
  it("are one for each event of a subscription that renews, fails and closes", async () => {
    const { stand, mail } = await buy(true);

    await runTwiceAt(stand, stand.clock.now(), mail);

    payCharges(stand);
    await runTwiceAt(stand, await endOf(stand), mail);

    declineCharges(stand);

    const declinedAt = await endOf(stand);

    await runTwiceAt(stand, declinedAt, mail);
    await runTwiceAt(stand, after(declinedAt, REPEAT_MS), mail);
    await runTwiceAt(stand, after(declinedAt, GRACE_MS), mail);
    await runTwiceAt(stand, after(declinedAt, GRACE_MS + MS_PER_DAY), mail);

    await expectSent(stand, mail, [
      "Payment received",
      "Renewed",
      "Payment failed",
      "Your access is about to close",
      "Your access is closed",
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
  });

  it("are the payment and the reminder of a one-off period", async () => {
    const { stand, mail } = await buy(false);
    const endsAt = await endOf(stand);

    await runTwiceAt(stand, stand.clock.now(), mail);
    await runTwiceAt(stand, after(endsAt, -NOTICE_MS), mail);
    await runTwiceAt(stand, endsAt, mail);

    await expectSent(stand, mail, ["Payment received", "Ending on 7 April 2027"]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
  });

  it("are the payment and the cancel of a cancelled period", async () => {
    const { stand, mail } = await buy(true);
    const { id, currentPeriodEnd } = await readRow(stand);

    await runTwiceAt(stand, stand.clock.now(), mail);
    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, id);
    await runTwiceAt(stand, stand.clock.now(), mail);
    await runTwiceAt(stand, after(currentPeriodEnd, -NOTICE_MS), mail);
    await runTwiceAt(stand, currentPeriodEnd, mail);

    await expectSent(stand, mail, ["Payment received", "Cancelled"]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
  });
});
