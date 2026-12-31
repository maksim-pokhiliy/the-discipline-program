import { Role } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  listLinksOf,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsStranger, orderDataOf, requestOf } from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_SECOND } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Address = { email: string; userId?: string };

const payAndRenew = async (stand: OrderStand): Promise<Address> => {
  const { email, account } = await buyAsStranger(stand, { autoRenew: true });

  stand.clock.advance(MS_PER_HOUR);

  return { email, userId: account.id };
};

const inviteCoach = async (): Promise<Address> => {
  const { email, id: userId } = await createAccount(ids, { role: Role.COACH });

  return { email, userId };
};

type Answer = "PAGE" | "SET_PASSWORD" | "WRITE_TO_US";

const ADDRESSES: [
  name: string,
  outcome: Answer,
  make: (stand: OrderStand) => Promise<Address> | Address,
][] = [
  ["nobody", "PAGE", () => ({ email: newEmail() })],
  ["an account without a password that cannot be sold to", "SET_PASSWORD", payAndRenew],
  ["a member of the staff", "WRITE_TO_US", inviteCoach],
];

describe("the sixty-first start of a minute whose sixty are thirty seconds old", () => {
  it.each(ADDRESSES)("is refused for thirty seconds: the address of %s", async (...address) => {
    const [, outcome, make] = address;
    const stand = await createOrderStand(ids);

    stand.clock.advance(500 * MS_PER_DAY);

    const { email, userId = "" } = await make(stand);
    const linksBefore = await listLinksOf(userId);

    await cleanupRaw.purchaseOrder.createMany({
      data: Array.from({ length: 60 }, () => ({
        ...orderDataOf(stand),
        email: newEmail(),
        createdAt: after(stand.clock.now(), -30 * MS_PER_SECOND),
      })),
    });

    await expect(stand.orders.start(requestOf(stand, { email }))).rejects.toMatchObject({
      statusCode: 429,
      details: { retryAfter: 30 },
    });
    expect(await listLinksOf(userId)).toEqual(linksBefore);

    stand.clock.advance(30 * MS_PER_SECOND);

    expect(await stand.orders.start(requestOf(stand, { email }))).toMatchObject({ outcome });
  });
});
