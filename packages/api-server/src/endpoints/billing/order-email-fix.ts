import { Prisma, type Purchase } from "@prisma/client";

import {
  type FixOrderEmailRequest,
  type FixOrderEmailResponse,
  type SendOrderLetterResponse,
} from "@repo/contracts/billing/purchase";
import { ConflictError, GoneError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { handlePrismaError, withMappedErrors } from "../../utils";
import {
  endResetLinksInTx,
  holdLiveLinksInTx,
  moveAddressInTx,
  readAddressOwner,
  withdrawLinksInTx,
} from "../iam/account-by-email";
import { iamInviteTokenApi, lockAccountLinks } from "../iam/invite-token";
import { hashPlainToken } from "../iam/plain-token";

import { type AnsweredOrder, isOfHolder, readFate, readOrderBySecret } from "./order-answers";
import { lockOrder } from "./order-conversion";
import { hasNoPassword, oweLetterAgainInTx } from "./password-link";
import { lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { findKeptPurchase, isReturnedInFull } from "./purchase-kept";

const UNIQUE_VIOLATION = "P2002";
const WRITE_TO_US = { outcome: "WRITE_TO_US" } as const;
const PASSWORD_SET = { outcome: "PASSWORD_SET" } as const;

type PaidPurchase = Pick<Purchase, "id" | "userId" | "providerRef" | "amountCents">;

type Repair = {
  order: Pick<AnsweredOrder, "id" | "email">;
  purchase: PaidPurchase;
  email: string;
  now: Date;
};

const holdAccount = async (tx: TxClient, userId: string): Promise<void> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);
  await lockAccountLinks(tx, userId);
  await holdLiveLinksInTx(tx, userId);
};

const withHeldAccount = <T>(userId: string, work: (tx: TxClient) => Promise<T>): Promise<T> =>
  withMappedErrors(
    prisma.$transaction(async (tx) => {
      await holdAccount(tx, userId);

      return work(tx);
    }, TX_BUDGET_DEFAULT),
    "Billing email",
  );

const sendAgainInTx = async (
  tx: TxClient,
  { id: purchaseId, userId }: Pick<Purchase, "id" | "userId">,
  now: Date,
): Promise<SendOrderLetterResponse> => {
  if (!(await hasNoPassword(tx, userId))) {
    return PASSWORD_SET;
  }

  await oweLetterAgainInTx(tx, purchaseId, now);

  return { outcome: "SENT" };
};

const sendAgain = (
  purchase: Pick<Purchase, "id" | "userId">,
  now: Date,
): Promise<SendOrderLetterResponse> =>
  withHeldAccount(purchase.userId, (tx) => sendAgainInTx(tx, purchase, now));

const sendAgainTo = (
  email: string,
  purchase: Pick<Purchase, "id" | "userId">,
  now: Date,
): Promise<FixOrderEmailResponse> =>
  withHeldAccount(purchase.userId, async (tx) => {
    const movedAccount = await tx.user.findFirst({
      where: { id: purchase.userId, email: { not: email }, password: null, deletedAt: null },
      select: { id: true },
    });

    if (movedAccount !== null) {
      return WRITE_TO_US;
    }

    const { outcome } = await sendAgainInTx(tx, purchase, now);

    return outcome === "SENT" ? { outcome: "FIXED", email } : PASSWORD_SET;
  });

const isAccountOfOthersToo = async (
  tx: TxClient,
  { id: purchaseId, userId }: PaidPurchase,
): Promise<boolean> => {
  const otherPurchase = await tx.purchase.findFirst({
    where: { userId, id: { not: purchaseId } },
    select: { id: true },
  });
  const linkOfPerson = await tx.userInviteToken.findFirst({
    where: { userId, createdByAdminId: { not: null } },
    select: { id: true },
  });

  return otherPurchase !== null || linkOfPerson !== null;
};

const lockRepair = async (tx: TxClient, { order, purchase }: Repair): Promise<void> => {
  const { email } = await lockOrder(tx, order.id, START_LOCK_WAIT_MS);

  if (email !== order.email) {
    throw new ConflictError("The address of this order has just been changed");
  }

  await holdAccount(tx, purchase.userId);
};

const refusalOf = async (
  tx: TxClient,
  { order, purchase }: Repair,
): Promise<FixOrderEmailResponse | null> => {
  const owner = await readAddressOwner(tx, order.email);

  if (owner.kind === "NOBODY" || owner.userId !== purchase.userId) {
    return WRITE_TO_US;
  }

  if (owner.kind === "WITH_PASSWORD") {
    return PASSWORD_SET;
  }

  const isRefused =
    owner.kind !== "ATHLETE_WITHOUT_PASSWORD" ||
    (await isReturnedInFull(tx, purchase)) ||
    (await isAccountOfOthersToo(tx, purchase));

  return isRefused ? WRITE_TO_US : null;
};

const repairInTx = async (tx: TxClient, repair: Repair): Promise<FixOrderEmailResponse> => {
  await lockRepair(tx, repair);

  const refusal = await refusalOf(tx, repair);

  if (refusal !== null) {
    return refusal;
  }

  const { order, purchase, email, now } = repair;
  const { userId } = purchase;

  if ((await moveAddressInTx(tx, { userId, from: order.email, to: email })) !== "MOVED") {
    return WRITE_TO_US;
  }

  await endResetLinksInTx(tx, userId, now);
  await tx.purchaseOrder.update({ where: { id: order.id }, data: { email } });
  await withdrawLinksInTx(tx, userId);
  await oweLetterAgainInTx(tx, purchase.id, now);

  return { outcome: "FIXED", email };
};

const isAddressTaken = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION;

const moveToAddress = async (repair: Repair): Promise<FixOrderEmailResponse> => {
  try {
    return await prisma.$transaction((tx) => repairInTx(tx, repair), TX_BUDGET_DEFAULT);
  } catch (error) {
    return isAddressTaken(error)
      ? WRITE_TO_US
      : handlePrismaError(error, { entity: "Purchase order" });
  }
};

export const fixOrderEmail = async (
  { secret, email }: FixOrderEmailRequest,
  now: Date,
): Promise<FixOrderEmailResponse> => {
  const order = await readOrderBySecret(secret);
  const fate = await readFate(order);

  if (fate.kind !== "KEPT" || isOfHolder(order)) {
    return WRITE_TO_US;
  }

  const { purchase } = fate;

  if (email === purchase.user.email) {
    return sendAgainTo(email, purchase, now);
  }

  if (!(await hasNoPassword(prisma, purchase.userId))) {
    return PASSWORD_SET;
  }

  return order.isAccountOpened ? moveToAddress({ order, purchase, email, now }) : WRITE_TO_US;
};

export const sendOrderLetter = async (
  secret: string,
  now: Date,
): Promise<SendOrderLetterResponse> => {
  const fate = await readFate(await readOrderBySecret(secret));

  if (fate.kind !== "KEPT") {
    throw new GoneError("This order has no payment to write about");
  }

  return sendAgain(fate.purchase, now);
};

const findPurchaseOfLink = async (plainToken: string): Promise<Purchase | null> => {
  if (!(await iamInviteTokenApi.canAskForLetter(plainToken))) {
    return null;
  }

  const link = await prisma.userInviteToken.findUnique({
    where: { tokenHash: hashPlainToken(plainToken) },
    select: { userId: true },
  });

  return link === null ? null : findKeptPurchase(prisma, link.userId);
};

export const sendOrderLetterByLink = async (inviteToken: string, now: Date): Promise<void> => {
  const purchase = await withMappedErrors(findPurchaseOfLink(inviteToken), "Password link");

  if (purchase === null || (await sendAgain(purchase, now)).outcome !== "SENT") {
    throw new GoneError("This link cannot bring a new letter");
  }
};
