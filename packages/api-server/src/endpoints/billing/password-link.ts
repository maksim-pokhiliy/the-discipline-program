import crypto from "node:crypto";

import { type Prisma, type Subscription } from "@prisma/client";

import { letterLanguageOf } from "@repo/email";
import { billingEnv } from "@repo/env/billing";
import { PaymentsUnavailableError } from "@repo/errors";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import { findOrThrow, withMappedErrors } from "../../utils";
import { holdLiveLinksInTx } from "../iam/account-by-email";
import { iamInviteTokenApi, lockAccountLinks } from "../iam/invite-token";
import { hashPlainToken } from "../iam/plain-token";

import { eventKeyOf, type LinkedEmailEvent, writeOwedEmail } from "./owed-email";
import { paidFactsOf } from "./owed-email-facts";
import { type ClaimedEmail, type LetterLink, type PasswordLink } from "./owed-email-truth";
import { platformUrl } from "./purchase-invoice";
import { isReturnedInFull } from "./purchase-kept";

const LINK_KEY_INFO = "tdp:billing:password-link:v1";
const LINK_KEY_BYTES = 32;
const MS_PER_HOUR = 3_600_000;
const AGAIN = "again";

export const WITHOUT_PASSWORD = {
  password: null,
  deletedAt: null,
} satisfies Prisma.UserWhereInput;

export const canDeriveLinks = (): boolean => billingEnv.BILLING_ENCRYPTION_KEY !== undefined;

const derivePlainToken = (eventKey: string): string => {
  const key = billingEnv.BILLING_ENCRYPTION_KEY;

  if (key === undefined) {
    throw new PaymentsUnavailableError();
  }

  const linkKey = crypto.hkdfSync(
    "sha256",
    Buffer.from(key, "base64"),
    "",
    LINK_KEY_INFO,
    LINK_KEY_BYTES,
  );

  return crypto.createHmac("sha256", Buffer.from(linkKey)).update(eventKey).digest("base64url");
};

const readLetterName = (eventKey: string): { purchaseId: string; isAgain: boolean } => {
  const [, purchaseId = "", word] = eventKey.split(":");

  return { purchaseId, isAgain: word === AGAIN };
};

export const hasNoPassword = async (
  client: Pick<TxClient, "user">,
  userId: string,
): Promise<boolean> =>
  (await client.user.findFirst({
    where: { id: userId, ...WITHOUT_PASSWORD },
    select: { id: true },
  })) !== null;

export const holdPasswordInTx = async (tx: TxClient, userId: string): Promise<void> => {
  await lockAccountLinks(tx, userId);
  await holdLiveLinksInTx(tx, userId);
};

const lapseWithLinkOf = (event: LinkedEmailEvent, linkEndsAt: Date): Date =>
  event.kind === "PASSWORD_REMINDER" && event.periodEnd < linkEndsAt ? event.periodEnd : linkEndsAt;

export const oweLetterWithLinkInTx = async (
  tx: TxClient,
  subscription: Pick<Subscription, "id" | "userId">,
  event: LinkedEmailEvent,
  now: Date,
): Promise<void> => {
  const { id: subscriptionId, userId } = subscription;
  const { kind, facts } = event;
  const eventKey = eventKeyOf(subscriptionId, event);

  await lockAccountLinks(tx, userId);

  if ((await tx.billingEmail.findUnique({ where: { eventKey }, select: { id: true } })) !== null) {
    return;
  }

  const { expiresAt } = await iamInviteTokenApi.issueInTx(tx, {
    userId,
    createdByAdminId: null,
    plainToken: derivePlainToken(eventKey),
    now,
  });
  const lapsesAt = lapseWithLinkOf(event, expiresAt);

  await writeOwedEmail(tx, subscriptionId, { eventKey, kind, facts, lapsesAt }, now);
};

export const oweLetterAgainInTx = async (
  tx: TxClient,
  purchaseId: string,
  now: Date,
  { keepsLastLink = false }: { keepsLastLink?: boolean } = {},
): Promise<void> => {
  const purchase = await findOrThrow(
    tx.purchase.findUnique({ where: { id: purchaseId } }),
    "Purchase",
  );
  const { userId, productId } = purchase;
  const subscription = await findOrThrow(
    tx.subscription.findUnique({ where: { userId_productId: { userId, productId } } }),
    "Subscription",
  );
  const firstKey = eventKeyOf(subscription.id, { kind: "ACTIVE", purchaseId });
  const eventKey = `${firstKey}:${AGAIN}:${crypto.randomUUID()}`;

  const { expiresAt: lapsesAt } = await iamInviteTokenApi.issueWithinLimitInTx(tx, {
    userId,
    createdByAdminId: null,
    plainToken: derivePlainToken(eventKey),
    now,
    keepsLastLink,
  });
  const facts = paidFactsOf(subscription, purchase);

  await tx.billingEmail.updateMany({
    where: { kind: "ACTIVE", settledAt: null, subscription: { userId } },
    data: { settledAt: now, outcome: "LAPSED" },
  });
  await writeOwedEmail(tx, subscription.id, { eventKey, kind: "ACTIVE", facts, lapsesAt }, now);
};

const findLiveLink = async (
  { eventKey, locale }: Pick<ClaimedEmail, "eventKey" | "locale">,
  now: Date,
): Promise<PasswordLink | null> => {
  if (!canDeriveLinks()) {
    return null;
  }

  const plainToken = derivePlainToken(eventKey);
  const link = await prisma.userInviteToken.findFirst({
    where: {
      tokenHash: hashPlainToken(plainToken),
      consumedAt: null,
      expiresAt: { gt: now },
      user: { password: null },
    },
    select: { createdAt: true, expiresAt: true },
  });

  if (link === null) {
    return null;
  }

  const { createdAt, expiresAt } = link;

  return {
    url: platformUrl(`/invite/${plainToken}`, letterLanguageOf(locale)),
    expiresInHours: Math.round((expiresAt.getTime() - createdAt.getTime()) / MS_PER_HOUR),
    expiresAt,
  };
};

const isPaymentReturned = async (purchaseId: string): Promise<boolean> => {
  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    select: { providerRef: true, amountCents: true },
  });

  return purchase !== null && isReturnedInFull(prisma, purchase);
};

const lookUpLink = async (email: ClaimedEmail, now: Date): Promise<LetterLink> => {
  const {
    eventKey,
    kind,
    subscription: { userId },
  } = email;

  if (kind !== "ACTIVE" && kind !== "PASSWORD_REMINDER") {
    return { kind: "NONE" };
  }

  const passwordLink = await findLiveLink(email, now);

  if (kind === "PASSWORD_REMINDER") {
    return passwordLink === null ? { kind: "DEAD" } : { kind: "LIVE", passwordLink };
  }

  const { purchaseId, isAgain } = readLetterName(eventKey);

  if (passwordLink === null) {
    if (await hasNoPassword(prisma, userId)) {
      return { kind: "PASSWORD_MISSING" };
    }

    return { kind: isAgain ? "DEAD" : "NONE" };
  }

  return (await isPaymentReturned(purchaseId)) ? { kind: "DEAD" } : { kind: "LIVE", passwordLink };
};

export const readLetterLink = (email: ClaimedEmail, now: Date): Promise<LetterLink> =>
  withMappedErrors(lookUpLink(email, now), "Password link");
