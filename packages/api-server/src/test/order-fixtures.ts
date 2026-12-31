import {
  type BillingWebhookEvent,
  type PasswordResetToken,
  type Prisma,
  type Purchase,
  type PurchaseOrder,
  type User,
  type UserInviteToken,
} from "@prisma/client";

import { PeriodUnit } from "@repo/contracts/common";

import { addPeriodInKyiv } from "../endpoints/billing/kyiv-calendar";
import { type BillingOrderApi, createBillingOrderApi } from "../endpoints/billing/order";
import { sha256Hex } from "../utils";

import {
  type BillingFixtureIds,
  cleanupBillingFixtures,
  createTrackedBuyerWithoutPassword,
  PASSWORD_HASH,
} from "./billing-helpers";
import { cleanupRaw, createTestCoach, createTestUser } from "./helpers";
import { listEmailsOf } from "./owed-email-fixtures";
import { createPurchaseStand, MS_PER_HOUR, type PurchaseStand } from "./purchase-stand";
import { type ProductOnSale } from "./storefront-fixtures";

export { PASSWORD_HASH };

export const LINK_LIFE_MS = 72 * MS_PER_HOUR;

const typedEmails: string[] = [];

export type OrderStand = PurchaseStand & {
  orders: BillingOrderApi;
  waits: number[];
  hooks: { onWait?: (() => Promise<void>) | undefined };
};

export const fourWeeksAfter = (start: Date): Date =>
  addPeriodInKyiv(start, { periodCount: 4, periodUnit: PeriodUnit.WEEK });

export const trackEmail = (email: string): string => {
  typedEmails.push(email.trim().toLowerCase());

  return email;
};

export const newEmail = (): string => trackEmail(`newcomer-${crypto.randomUUID()}@orders.test`);

export const createOrderStand = async (
  ids: BillingFixtureIds,
  onSale?: ProductOnSale,
): Promise<OrderStand> => {
  const stand = await createPurchaseStand(ids, onSale);
  const waits: number[] = [];
  const hooks: OrderStand["hooks"] = {};

  return {
    ...stand,
    waits,
    hooks,
    orders: createBillingOrderApi({
      getPayment: () => stand.payment.port,
      now: stand.clock.now,
      wait: async (ms) => {
        waits.push(ms);
        stand.clock.advance(ms);
        await hooks.onWait?.();
      },
    }),
  };
};

export const createOrderStandWithoutPassword = async (
  ids: BillingFixtureIds,
  onSale?: ProductOnSale,
): Promise<OrderStand> => ({
  ...(await createOrderStand(ids, onSale)),
  buyer: await createTrackedBuyerWithoutPassword(ids),
});

export const cleanupOrderFixtures = async (ids: BillingFixtureIds): Promise<void> => {
  const accounts = await cleanupRaw.user.findMany({
    where: { email: { in: typedEmails } },
    select: { id: true },
  });

  ids.buyerIds.push(...accounts.map(({ id }) => id));
  await cleanupBillingFixtures(ids);
};

export const createAccount = async (
  ids: BillingFixtureIds,
  overrides: Parameters<typeof createTestUser>[0] = {},
): Promise<User> => {
  const user = await createTestUser({ email: newEmail(), ...overrides });

  ids.buyerIds.push(user.id);

  return user;
};

export const createHolder = (
  ids: BillingFixtureIds,
  overrides: Parameters<typeof createTestUser>[0] = {},
): Promise<User> => createAccount(ids, { password: PASSWORD_HASH, ...overrides });

export const createInvitingCoach = async (ids: BillingFixtureIds): Promise<User> => {
  const { user } = await createTestCoach();

  ids.planCreatorIds.push(user.id);

  return user;
};

export const readOrder = (id: string): Promise<PurchaseOrder> =>
  cleanupRaw.purchaseOrder.findUniqueOrThrow({ where: { id } });

export const changeOrder = (
  id: string,
  data: Prisma.PurchaseOrderUncheckedUpdateInput,
): Promise<PurchaseOrder> => cleanupRaw.purchaseOrder.update({ where: { id }, data });

export const listOrdersFor = ({
  onSale,
}: Pick<PurchaseStand, "onSale">): Promise<PurchaseOrder[]> =>
  cleanupRaw.purchaseOrder.findMany({
    where: { productId: onSale.product.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const listPurchasesFor = ({ onSale }: Pick<PurchaseStand, "onSale">): Promise<Purchase[]> =>
  cleanupRaw.purchase.findMany({
    where: { productId: onSale.product.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const findAccount = (email: string): Promise<User | null> =>
  cleanupRaw.user.findUnique({ where: { email } });

export const readAccount = (email: string): Promise<User> =>
  cleanupRaw.user.findUniqueOrThrow({ where: { email } });

export const listLinksOf = (userId: string): Promise<UserInviteToken[]> =>
  cleanupRaw.userInviteToken.findMany({
    where: { userId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const listLiveLinksOf = async (userId: string): Promise<UserInviteToken[]> =>
  (await listLinksOf(userId)).filter(({ consumedAt }) => consumedAt === null);

type LinkOptions = {
  createdAt: Date;
  createdByAdminId?: string | null;
  expiresAt?: Date;
  consumedAt?: Date | null;
};

export const createLink = async (
  userId: string,
  { createdAt, createdByAdminId = null, expiresAt, consumedAt = null }: LinkOptions,
): Promise<{ plainToken: string; link: UserInviteToken }> => {
  const plainToken = `test-link-${crypto.randomUUID()}`;

  return {
    plainToken,
    link: await cleanupRaw.userInviteToken.create({
      data: {
        userId,
        tokenHash: sha256Hex(plainToken),
        createdAt,
        createdByAdminId,
        expiresAt: expiresAt ?? new Date(createdAt.getTime() + LINK_LIFE_MS),
        consumedAt,
      },
    }),
  };
};

export const useUpLetters = async (
  userId: string,
  now: Date,
  issuerId: string | null = null,
): Promise<UserInviteToken[]> => {
  const ages = [3, 2, 1].map((hours) => new Date(now.getTime() - hours * MS_PER_HOUR));

  for (const createdAt of ages) {
    await createLink(userId, { createdAt, createdByAdminId: issuerId });
  }

  return listLinksOf(userId);
};

export const listEventsOfOrder = (orderId: string): Promise<BillingWebhookEvent[]> =>
  cleanupRaw.billingWebhookEvent.findMany({
    where: { orderId },
    orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
  });

export const setPassword = async (userId: string): Promise<void> => {
  await cleanupRaw.user.update({ where: { id: userId }, data: { password: PASSWORD_HASH } });
};

export const deleteAccount = async ({ id }: Pick<User, "id">, deletedAt: Date): Promise<void> => {
  await cleanupRaw.user.update({
    where: { id },
    data: { email: `deleted-${id}@orders.test`, deletedAt },
  });
};

export const createResetLink = async (
  userId: string,
  createdAt: Date,
): Promise<PasswordResetToken> =>
  cleanupRaw.passwordResetToken.create({
    data: {
      userId,
      tokenHash: sha256Hex(`test-reset-${crypto.randomUUID()}`),
      createdAt,
      expiresAt: new Date(createdAt.getTime() + MS_PER_HOUR),
    },
  });

export const listLiveResetLinksOf = (userId: string): Promise<PasswordResetToken[]> =>
  cleanupRaw.passwordResetToken.findMany({ where: { userId, consumedAt: null } });

export const takePicture = async (userId: string, orderId: string) => ({
  user: await cleanupRaw.user.findUnique({ where: { id: userId } }),
  order: await cleanupRaw.purchaseOrder.findUnique({ where: { id: orderId } }),
  links: await listLinksOf(userId),
  resetLinks: await cleanupRaw.passwordResetToken.findMany({
    where: { userId },
    orderBy: { id: "asc" },
  }),
  letters: await listEmailsOf(userId),
});
