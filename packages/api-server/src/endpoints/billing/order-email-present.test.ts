import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { holdTransaction } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  listLiveLinksOf,
  newEmail,
  setPassword,
  takePicture,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  linkIn,
  openOrder,
  payOrder,
  queueBehind,
  sendLetters,
  tellOrder,
} from "../../test/order-flows";
import { iamInviteTokenApi } from "../iam/invite-token";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the present address given by the secret of an order", () => {
  it("sends the letter again to an account that the order did not open", async () => {
    const stand = await createOrderStand(ids);
    const { email } = await createAccount(ids);
    const opened = await openOrder(stand, { email });

    await payOrder(stand, opened);
    await sendLetters(stand, createFakeEmail());

    expect(await stand.orders.fixEmail({ secret: opened.secret, email })).toEqual({
      outcome: "FIXED",
      email,
    });
    expect(await sendLetters(stand, createFakeEmail())).toMatchObject([
      { to: { email }, idempotencyKey: expect.stringContaining(":again:") },
    ]);
  });

  it("sends nothing when the password is set or the payment was returned", async () => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand);
    const { secret, email, account, order } = paid;

    await setPassword(account.id);

    const before = await takePicture(account.id, order.id);

    expect(await stand.orders.fixEmail({ secret, email })).toEqual({ outcome: "PASSWORD_SET" });
    expect(await takePicture(account.id, order.id)).toEqual(before);

    refundInvoice(paid.invoice, stand.clock.now());
    await tellOrder(stand, paid);

    expect(await stand.orders.fixEmail({ secret, email })).toEqual({ outcome: "WRITE_TO_US" });
  });
});

describe("an account whose address a person has changed", () => {
  it("is not moved by the secret of its order", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);

    await cleanupRaw.user.update({ where: { id: account.id }, data: { email: newEmail() } });

    const before = await takePicture(account.id, order.id);

    expect(await stand.orders.fixEmail({ secret, email: newEmail() })).toEqual({
      outcome: "WRITE_TO_US",
    });
    expect(await takePicture(account.id, order.id)).toEqual(before);
  });
});

describe("a letter asked for while the password is being set", () => {
  it("is not owed, and no new link is left", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);
    const [letter] = await sendLetters(stand, createFakeEmail());
    const plainToken = linkIn({ text: letter?.email.text ?? "" });
    const held = await holdTransaction(
      (tx) => tx.$executeRaw`SELECT 1 FROM users WHERE id = ${account.id} FOR UPDATE`,
    );

    const [, sent] = await queueBehind<unknown>(held, [
      () => iamInviteTokenApi.consume(plainToken, { password: "a new password 27" }),
      () => stand.orders.sendLetter(secret),
    ]);

    expect(sent).toMatchObject({ status: "fulfilled", value: { outcome: "PASSWORD_SET" } });
    expect(await listLiveLinksOf(account.id)).toEqual([]);
  });
});
