import { type BillingFixtureIds } from "./billing-helpers";
import { cleanupRaw } from "./helpers";
import { createSubscriber, type Subscriber } from "./renewal-fixtures";

export const takePasswordAway = async (
  userId: string,
  { isNameFromPurchase = true }: { isNameFromPurchase?: boolean } = {},
): Promise<void> => {
  await cleanupRaw.user.update({
    where: { id: userId },
    data: { password: null, isNameFromPurchase },
  });
};

export const createSubscriberWithoutPassword = async (
  ids: BillingFixtureIds,
  options: Parameters<typeof createSubscriber>[1] = {},
): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, options);

  await takePasswordAway(subscriber.stand.buyer.id);

  return subscriber;
};
