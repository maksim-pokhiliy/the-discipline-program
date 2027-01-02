import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { holdTransaction } from "../../test/concurrency";
import { raceBehind } from "../../test/lock-queue";
import {
  cleanupOrderFixtures,
  createOrderStand,
  newEmail,
  takePicture,
} from "../../test/order-fixtures";
import { buyAsStranger } from "../../test/order-flows";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the letter asked for again to the same address", () => {
  it.each([
    ["a password", () => ({})],
    ["a password and another address", () => ({ email: newEmail() })],
  ])("is not owed when the account gets %s before the lock", async (_name, alsoSet) => {
    const stand = await createOrderStand(ids);
    const { account, email, order, secret } = await buyAsStranger(stand);
    const before = await takePicture(account.id, order.id);
    const held = await holdTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${account.id}`}))`;
      await tx.user.update({
        where: { id: account.id },
        data: { password: "test-hash", ...alsoSet() },
      });
    });
    const [asked] = await raceBehind(held, [() => stand.orders.fixEmail({ secret, email })]);

    expect(asked).toEqual({ kind: "answered", answer: { outcome: "PASSWORD_SET" } });

    const { letters, links } = await takePicture(account.id, order.id);

    expect({ letters, links }).toEqual({ letters: before.letters, links: before.links });
  });
});
