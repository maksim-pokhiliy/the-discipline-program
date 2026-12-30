import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createClock, createGate, holdTransaction } from "../../test/concurrency";
import { createFakeEmail, SENT } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { untilAllWait } from "../../test/lock-waiters";
import { createOwedEmail, keysSentBy, readEmail, sendList } from "../../test/owed-email-fixtures";
import { MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";

const RETRY_AFTER_MS = 10 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();
const refusals: RefusedWrites[] = [];

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(refusals.splice(0).map((refusal) => refusal.allow()));
  await cleanupBillingFixtures(ids);
});

describe("two senders at once", () => {
  it("send an email once when both have listed it before either took it", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);
    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`SELECT 1 FROM app_billing_emails WHERE id = ${owed.email.id} FOR UPDATE`,
    );
    const senders = [sendList(mail, clock), sendList(mail, clock)];

    try {
      await untilAllWait(senders, "app_billing_emails");
    } finally {
      await held.commit();
    }

    await Promise.all(senders);

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
    expect(await readEmail(owed)).toMatchObject({ outcome: "SENT", attempts: 1 });
  });

  it("send an email once when the second comes while the first waits for Resend", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);
    const gate = createGate();

    mail.answerNext(async () => {
      await gate.pass();

      return SENT;
    });

    const first = sendList(mail, clock);

    await Promise.race([gate.reached, first]);
    await sendList(mail, clock);
    gate.open();
    await first;

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
    expect(await readEmail(owed)).toMatchObject({ outcome: "SENT", attempts: 1 });
  });
});

describe("a sending cut off before its record", () => {
  it("is repeated after ten minutes and not before, with the same key and the same words", async () => {
    const owed = await createOwedEmail(ids, "RENEWED");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "outcome",
      value: "SENT",
    });

    refusals.push(refusal);
    await Promise.allSettled([sendList(mail, clock)]);
    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
    expect(await refusal.countRefused()).toBeGreaterThan(0);
    await refusal.allow();
    await cleanupRaw.product.update({
      where: { id: owed.onSale.product.id },
      data: { title: "Another title" },
    });

    clock.advance(RETRY_AFTER_MS - 1);
    await sendList(mail, clock);
    expect(mail.sent).toHaveLength(1);

    clock.advance(2);
    await sendList(mail, clock);
    expect(mail.sent).toHaveLength(2);
    expect(mail.sent[1]).toEqual(mail.sent[0]);
    expect(await readEmail(owed)).toMatchObject({
      outcome: "SENT",
      firstTriedAt: PURCHASE_NOW,
      attempts: 2,
    });
  });
});
