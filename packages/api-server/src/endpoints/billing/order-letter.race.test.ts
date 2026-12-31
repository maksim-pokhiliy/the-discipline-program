import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { untilBlockedOrSettled } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listLiveLinksOf,
  type OrderStand,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  linkIn,
  type PaidOrder,
  requestOf,
  sendLetters,
} from "../../test/order-flows";
import { after } from "../../test/renewal-fixtures";

const ANY_LOCK = "";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const applyPaymentBeside = async (
  userId: string,
  ask: () => Promise<unknown>,
): Promise<PromiseSettledResult<unknown>[]> => {
  const asked: Promise<unknown>[] = [];
  const payment = cleanupRaw.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${userId}`}))`;
    await tx.$executeRaw`SELECT 1 FROM app_subscriptions WHERE "userId" = ${userId} FOR UPDATE`;

    const asking = ask();

    asked.push(asking);
    await untilBlockedOrSettled(ANY_LOCK, asking);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${userId}`}))`;
  });
  const [paid] = await Promise.allSettled([payment]);

  return [paid, ...(await Promise.allSettled(asked))];
};

type Ask = (stand: OrderStand, order: PaidOrder & { plainToken: string }) => Promise<unknown>;

const LETTERS_AGAIN: [name: string, answer: unknown, ask: Ask][] = [
  [
    "from the return page",
    { outcome: "SENT" },
    ({ orders }, { secret }) => orders.sendLetter(secret),
  ],
  [
    "by the address of the account itself",
    expect.objectContaining({ outcome: "FIXED" }),
    ({ orders }, { secret, email }) => orders.fixEmail({ secret, email }),
  ],
  [
    "from a dead link",
    undefined,
    ({ orders }, { plainToken }) => orders.sendLetterByLink(plainToken),
  ],
  [
    "by a start that asks for the password",
    { outcome: "SET_PASSWORD" },
    (stand, { email }) => stand.orders.start(requestOf(stand, { email })),
  ],
];

describe("a letter asked for again while a payment of the same account is applied", () => {
  it.each(LETTERS_AGAIN)("waits for the payment, and both pass: %s", async (_name, answer, ask) => {
    const stand = await createOrderStand(ids);
    const order = await buyAsStranger(stand, { autoRenew: true });
    const userId = order.account.id;
    const [letter] = await sendLetters(stand, createFakeEmail());
    const plainToken = linkIn({ text: letter?.email.text ?? "" });

    await cleanupRaw.userInviteToken.updateMany({
      where: { userId },
      data: { expiresAt: after(new Date(), -1) },
    });

    const outcomes = await applyPaymentBeside(userId, () => ask(stand, { ...order, plainToken }));

    expect(outcomes).toEqual([
      { status: "fulfilled", value: undefined },
      { status: "fulfilled", value: answer },
    ]);
    expect(await listLiveLinksOf(userId)).toHaveLength(1);
  });
});
