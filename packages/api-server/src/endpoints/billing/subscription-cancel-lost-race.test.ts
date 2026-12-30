import { beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingSubscriptionApi } from "./subscription";

const { findMany, updateMany, prisma } = vi.hoisted(() => {
  const subscriptionWrites = { findMany: vi.fn(), updateMany: vi.fn() };
  const readsOf = (row: object) => ({
    findUnique: async () => row,
    findUniqueOrThrow: async () => row,
    findFirst: async () => row,
    findFirstOrThrow: async () => row,
  });
  const product = { title: "Strength", deletedAt: null };
  const user = { id: "clz00000000000000000usr1", deletedAt: null };
  const client = {
    subscription: { ...readsOf({ product, user }), ...subscriptionWrites },
    product: readsOf(product),
    user: readsOf(user),
    billingEmail: { createMany: async () => ({ count: 1 }) },
    planEnrollment: { findMany: async () => [] },
    $executeRaw: async () => 0,
  };

  return {
    ...subscriptionWrites,
    prisma: { ...client, $transaction: (work: (tx: typeof client) => unknown) => work(client) },
  };
});

vi.mock("../../db/client", () => ({ prisma }));

const USER_ID = "clz00000000000000000usr1";
const SUBSCRIPTION_ID = "clz00000000000000000sub1";
const NOW = new Date("2027-03-01T08:00:00.000Z");
const MAX_ATTEMPTS = 3;

const ROW = {
  id: SUBSCRIPTION_ID,
  productId: "clz00000000000000000prd1",
  provider: "MONOBANK",
  status: "ACTIVE",
  autoRenew: true,
  currentPeriodStart: new Date("2027-02-10T08:00:00.000Z"),
  currentPeriodEnd: new Date("2027-03-10T08:00:00.000Z"),
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  price: null,
  product: { title: "Strength", isActive: true, deletedAt: null, plans: [], prices: [] },
};

const PERIOD_ENDS = [
  new Date("2027-03-10T08:00:00.000Z"),
  new Date("2027-04-07T08:00:00.000Z"),
  new Date("2027-05-05T08:00:00.000Z"),
] as const;

const LOST = { count: 0 };
const WON = { count: 1 };

const cancel = () =>
  createBillingSubscriptionApi({ now: () => NOW }).cancel(USER_ID, SUBSCRIPTION_ID);

describe("cancel, over a row that keeps changing", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    findMany.mockResolvedValue([ROW]);
  });

  it("reads again before each new write and answers the one that landed", async () => {
    const [firstEnd, secondEnd, lastEnd] = PERIOD_ENDS;

    findMany
      .mockResolvedValueOnce([{ ...ROW, currentPeriodEnd: firstEnd }])
      .mockResolvedValueOnce([{ ...ROW, currentPeriodEnd: secondEnd }])
      .mockResolvedValueOnce([{ ...ROW, currentPeriodEnd: lastEnd }]);
    updateMany.mockResolvedValueOnce(LOST).mockResolvedValueOnce(LOST).mockResolvedValueOnce(WON);

    await expect(cancel()).resolves.toMatchObject({
      status: "CANCELED",
      canceledAt: NOW,
      currentPeriodEnd: lastEnd,
    });
    expect(findMany).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(updateMany).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    expect(updateMany).toHaveBeenLastCalledWith({
      where: expect.objectContaining({ id: SUBSCRIPTION_ID, currentPeriodEnd: lastEnd }),
      data: expect.objectContaining({ status: "CANCELED", currentPeriodEnd: lastEnd }),
    });
  });

  it("gives up with a conflict after three lost writes", async () => {
    updateMany.mockResolvedValue(LOST);

    await expect(cancel()).rejects.toMatchObject({ code: "ALREADY_EXISTS", statusCode: 409 });
    expect(updateMany).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });
});
