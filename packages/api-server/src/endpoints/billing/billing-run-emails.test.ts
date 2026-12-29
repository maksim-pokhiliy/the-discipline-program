import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentsUnavailableError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  errorEventsOf,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith, SENT } from "../../test/fake-email";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  listEmailsOf,
  readEmail,
} from "../../test/owed-email-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
} from "../../test/purchase-stand";
import { after, createSubscriber } from "../../test/renewal-fixtures";

import { createBillingRunApi } from "./billing-run";

const EMAILS_A_RUN = 100;
const ONE_OFF = { subscription: { autoRenew: false, cardToken: null } };

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("the emails of a run", () => {
  it("come after the ends, the questions, the charges and the refund checks", async () => {
    const { stand } = await createSubscriber(ids, { form: "running" });
    const charged = await createNeighbour(ids, stand);
    const ended = await createNeighbour(ids, stand, ONE_OFF);
    const asker = await createNeighbour(ids, stand, { form: "expired" });
    const page = await createInvoicedPurchase(asker, {
      createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
      expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
    });
    const { payment } = stand;
    const mail = createFakeEmail();
    const seen: { calls: number; row: unknown }[] = [];

    await createOwedEmail(ids, "ACTIVE");
    payCharges(charged);
    mail.answerAlways(async () => {
      seen.push({ calls: payment.calls.length, row: await readRow(ended) });

      return SENT;
    });

    const report = await runOf(stand, mail);
    const { providerRef } = page.invoice;

    expect(seen[0]).toMatchObject({ calls: payment.calls.length, row: { status: "EXPIRED" } });
    expect(countCharges(stand)).toBe(1);
    expect(payment.calls.map(({ subject }) => subject)).toContain(providerRef);
    expect(report.refundChecks.done).toBeGreaterThan(0);
  });

  it("go out in the run that charged, and once", async () => {
    const { stand } = await createSubscriber(ids);
    const mail = createFakeEmail();
    const { title } = stand.onSale.product;

    payCharges(stand);

    expect(await runOf(stand, mail)).toMatchObject({
      charges: { paid: 1 },
      emails: { done: 1, failed: 0, stoppedBy: null },
    });
    expect(mail.sent).toMatchObject([
      { to: { email: stand.buyer.email }, email: { subject: `Renewed: ${title}` } },
    ]);

    await runHourly(stand, 2, mail);

    expect(mail.sent).toHaveLength(1);
    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([
      { kind: "RENEWED", outcome: "SENT" },
    ]);
  });

  it("are a hundred at most, and the next run sends the rest", async () => {
    const stand = await createPurchaseStand(ids);
    const crowd = await createOwedCrowd(ids, EMAILS_A_RUN + 1);
    const mail = createFakeEmail();

    expect(await runOf(stand, mail)).toMatchObject({
      emails: { done: EMAILS_A_RUN, failed: 0, stoppedBy: "LIMIT" },
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, EMAILS_A_RUN)));

    stand.clock.advance(MS_PER_HOUR);
    expect(await runOf(stand, mail)).toMatchObject({
      emails: { done: 1, failed: 0, stoppedBy: null },
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd));
  });

  it("go out on a server without the payment variables too", async () => {
    const { clock } = await createPurchaseStand(ids);
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const report = await createBillingRunApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      sendEmail: mail.sendEmail,
      now: clock.now,
    }).run();

    expect(report).toMatchObject({
      isPaymentsAvailable: false,
      emails: { done: 1, failed: 0, stoppedBy: null },
    });
    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
  });

  it("that no run can send are given up a day later, and a person hears of each once", async () => {
    const stand = await createPurchaseStand(ids);
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();

    mail.answerAlways(failedWith(null, "timeout"));
    await runOf(stand, mail);
    await runHourly(stand, (2 * MS_PER_DAY) / MS_PER_HOUR, mail);

    expect(await readEmail(owed)).toMatchObject({ outcome: "GIVEN_UP" });
    expect(errorEventsOf(observers)).toEqual(["billing.email.given_up"]);
    expect(new Set(keysSentBy(mail))).toEqual(new Set([owed.email.eventKey]));
  });
});
