import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf, refusalCodesOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import {
  changeOrder,
  cleanupOrderFixtures,
  createAccount,
  createInvitingCoach,
  createLink,
  createOrderStand,
  listLinksOf,
  listLiveLinksOf,
  setPassword,
  useUpLetters,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  LINK_IN_LETTER,
  linkIn,
  openOrder,
  payOrder,
  sendLetters,
  tellOrder,
} from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const UNKNOWN_SECRET = "a".repeat(43);
const TOO_MANY = { kind: "refused", statusCode: 429, code: "TOO_MANY_REQUESTS" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the letter asked for again by the secret of a paid order", () => {
  it("is a new letter with a new link, and the old link is dead", async () => {
    const stand = await createOrderStand(ids);
    const { order, secret, account, email } = await buyAsStranger(stand);
    const [first] = await sendLetters(stand, createFakeEmail());
    const oldToken = linkIn({ text: first?.email.text ?? "" });

    stand.clock.advance(MS_PER_HOUR);

    expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "SENT" });

    const [again, ...others] = await sendLetters(stand, createFakeEmail());
    const newToken = linkIn({ text: again?.email.text ?? "" });

    expect(others).toEqual([]);
    expect(again).toMatchObject({
      to: { email },
      idempotencyKey: expect.stringContaining(`active:${order.id}:again:`),
    });
    expect(newToken).not.toBe(oldToken);
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
    await expect(iamInviteTokenApi.validate(newToken)).resolves.toMatchObject({ email });
    await expect(iamInviteTokenApi.validate(oldToken)).rejects.toMatchObject({ statusCode: 410 });
  });

  it("takes the place of a letter that has not left yet", async () => {
    const stand = await createOrderStand(ids);
    const { order, secret } = await buyAsStranger(stand);

    await stand.orders.sendLetter(secret);

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters.map(({ idempotencyKey }) => idempotencyKey)).toEqual([
      expect.stringContaining(`active:${order.id}:again:`),
    ]);
    expect(letters[0]?.email.text).toMatch(LINK_IN_LETTER);
  });

  it("does not leave when the password was set before", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);

    await sendLetters(stand, createFakeEmail());
    await stand.orders.sendLetter(secret);
    await setPassword(account.id);

    expect(await sendLetters(stand, createFakeEmail())).toEqual([]);
    expect(await listEmailsOf(account.id)).toMatchObject([
      { outcome: "SENT" },
      { outcome: "LAPSED" },
    ]);
  });

  it("is not sent to an account that has its password", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);

    await setPassword(account.id);

    const links = await listLinksOf(account.id);

    expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "PASSWORD_SET" });
    expect(await listEmailsOf(account.id)).toHaveLength(1);
    expect(await listLinksOf(account.id)).toEqual(links);
  });
});

describe("the letter asked for by the secret of an order without a payment that is kept", () => {
  it("is refused with 410 for an order that is not paid", async () => {
    const stand = await createOrderStand(ids);
    const { order, secret } = await openOrder(stand);

    for (const stage of ["OPEN", "CLOSED", "REFUNDED"] as const) {
      await changeOrder(order.id, { stage });

      expect(await outcomeOf(stand.orders.sendLetter(secret))).toMatchObject({
        kind: "refused",
        statusCode: 410,
        code: "GONE",
      });
    }
  });

  it("is refused with 410 after the payment was returned in full", async () => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand);

    refundInvoice(paid.invoice, stand.clock.now());
    await tellOrder(stand, paid);

    const links = await listLinksOf(paid.account.id);

    expect(await outcomeOf(stand.orders.sendLetter(paid.secret))).toMatchObject({
      kind: "refused",
      statusCode: 410,
    });
    expect(await listLinksOf(paid.account.id)).toEqual(links);
  });

  it("is refused with 410 after the payment was returned in full to an account with a password", async () => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand);

    await setPassword(paid.account.id);
    refundInvoice(paid.invoice, stand.clock.now());
    await tellOrder(stand, paid);

    expect(await outcomeOf(stand.orders.sendLetter(paid.secret))).toMatchObject({
      kind: "refused",
      statusCode: 410,
      code: "GONE",
    });
  });

  it("is refused for an unknown secret just as the status is", async () => {
    const stand = await createOrderStand(ids);
    const ofLetter = await outcomeOf(stand.orders.sendLetter(UNKNOWN_SECRET));

    expect(ofLetter).toMatchObject({ kind: "refused", statusCode: 404, code: "NOT_FOUND" });
    expect(ofLetter).toEqual(await outcomeOf(stand.orders.readStatus(UNKNOWN_SECRET)));
  });
});

describe("three letters in 24 hours for one account", () => {
  it("count the payment's own: two more go, the next is refused and leaves the last link alive", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);

    stand.clock.advance(MS_PER_HOUR);
    expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "SENT" });
    stand.clock.advance(MS_PER_HOUR);
    expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "SENT" });
    stand.clock.advance(MS_PER_HOUR);

    const links = await listLinksOf(account.id);
    const letters = await listEmailsOf(account.id);

    expect(await outcomeOf(stand.orders.sendLetter(secret))).toMatchObject(TOO_MANY);
    expect(await listLinksOf(account.id)).toEqual(links);
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
    expect(await listEmailsOf(account.id)).toEqual(letters);

    stand.clock.advance(MS_PER_DAY - 3 * MS_PER_HOUR + MS_PER_SECOND);
    expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "SENT" });
  });

  it("count the invitations of a coach", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);
    const coach = await createInvitingCoach(ids);

    for (const hours of [3, 2]) {
      await createLink(account.id, {
        createdAt: after(stand.clock.now(), -hours * MS_PER_HOUR),
        createdByAdminId: coach.id,
        consumedAt: stand.clock.now(),
      });
    }

    expect(await outcomeOf(stand.orders.sendLetter(secret))).toMatchObject(TOO_MANY);
  });

  it("never stop the letter of a payment", async () => {
    const stand = await createOrderStand(ids);
    const athlete = await createAccount(ids);
    const opened = await openOrder(stand, { email: athlete.email });

    await useUpLetters(athlete.id, stand.clock.now());
    await payOrder(stand, opened);

    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(letter?.idempotencyKey).toBe(`active:${opened.order.id}`);
    expect(letter?.email.text).toMatch(LINK_IN_LETTER);
    expect(await listLinksOf(athlete.id)).toHaveLength(4);
  });

  it("give one letter to two requests at once with one place left", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);

    await createLink(account.id, {
      createdAt: after(stand.clock.now(), -MS_PER_HOUR),
      consumedAt: stand.clock.now(),
    });

    const outcomes = await Promise.all([
      outcomeOf(stand.orders.sendLetter(secret)),
      outcomeOf(stand.orders.sendLetter(secret)),
    ]);

    expect(refusalCodesOf(outcomes)).toEqual(["TOO_MANY_REQUESTS"]);
    expect(outcomes.filter(({ kind }) => kind === "answered")).toHaveLength(1);
    expect(await listLinksOf(account.id)).toHaveLength(3);
    expect(await listEmailsOf(account.id)).toHaveLength(2);
  });
});
