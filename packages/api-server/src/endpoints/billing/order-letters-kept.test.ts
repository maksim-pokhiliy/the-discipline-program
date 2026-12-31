import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createOrderStand,
  newEmail,
  readOrder,
} from "../../test/order-fixtures";
import { buyAsStranger, LINK_IN_LETTER, sendLetters, tellOrder } from "../../test/order-flows";
import { MS_PER_MINUTE } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a refund of a part of the payment", () => {
  it("takes away neither the letter nor the repair of the address", async () => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand);
    const { invoice, order, secret } = paid;
    const email = newEmail();

    refundInvoice(invoice, stand.clock.now(), 1);
    await tellOrder(stand, paid);

    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(letter?.email.text).toMatch(LINK_IN_LETTER);
    expect(await readOrder(order.id)).toMatchObject({ stage: "PAID" });
    expect(await stand.orders.readStatus(secret)).toMatchObject({ state: "RECEIVED" });
    expect(await stand.orders.fixEmail({ secret, email })).toEqual({ outcome: "FIXED", email });
  });
});

describe("a letter asked for again by one buyer", () => {
  it("leaves the unsent letter of another one", async () => {
    const stand = await createOrderStand(ids);
    const [asking, other] = [await buyAsStranger(stand), await buyAsStranger(stand)];

    await stand.orders.sendLetter(asking.secret);

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters.map(({ to }) => to.email).sort()).toEqual([asking.email, other.email].sort());
  });
});

describe("letters owed with the encryption key and sent on a server without it", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("all leave, and none carries a link", async () => {
    const stand = await createOrderStand(ids);
    const mail = createFakeEmail();
    const first = await buyAsStranger(stand);

    await stand.orders.sendLetter(first.secret);
    await buyAsStranger(stand);
    vi.resetModules();
    vi.stubEnv("BILLING_ENCRYPTION_KEY", undefined);

    const { sendOwedEmails } = await import("./email-sending");
    const { now } = stand.clock;
    const deadline = after(now(), MS_PER_MINUTE);

    expect(
      await sendOwedEmails(
        { sendEmail: mail.sendEmail, now },
        { limit: 10, deadline, isFirstTryOnly: false },
      ),
    ).toEqual({ done: 2, failed: 0, stoppedBy: null });
    expect(mail.sent).toHaveLength(2);
    expect(mail.sent.filter(({ email }) => LINK_IN_LETTER.test(email.text))).toEqual([]);
  });
});
