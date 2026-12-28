import { type Prisma, type Purchase } from "@prisma/client";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { EXPIRY_MARGIN_MS } from "./purchase-invoice";
import { MISMATCH } from "./purchase-mismatch";

const CHARGE_ASKED_AFTER_MS = 5 * 60_000;
const ASKED_AGAIN_AFTER_MS = 23 * 60 * 60_000;
const DOUBT_LIFE_MS = 30 * MS_PER_DAY;

const WAITING_SELECT = {
  id: true,
  kind: true,
  stage: true,
  createdAt: true,
  expiresAt: true,
  deliveredAt: true,
  checkedAt: true,
} satisfies Prisma.PurchaseSelect;

export type WaitingRecord = Prisma.PurchaseGetPayload<{ select: typeof WAITING_SELECT }>;

export const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

const notAskedLately = (now: Date): Prisma.PurchaseWhereInput => ({
  OR: [{ checkedAt: null }, { checkedAt: { lte: before(now, ASKED_AGAIN_AFTER_MS) } }],
});

const unsettledWhere = (now: Date): Prisma.PurchaseWhereInput => ({
  OR: [
    { stage: "PAID", deliveredAt: null },
    { webhookEvents: { some: { processedAt: null } } },
    { stage: "OPEN", expiresAt: { lte: before(now, EXPIRY_MARGIN_MS) } },
    {
      stage: "CLAIMED",
      kind: "RENEWAL",
      createdAt: { lte: before(now, CHARGE_ASKED_AFTER_MS) },
    },
    {
      stage: "UNCONFIRMED",
      createdAt: { gt: before(now, DOUBT_LIFE_MS) },
      AND: [
        { OR: [{ kind: "RENEWAL" }, { providerRef: { not: null } }] },
        { OR: [{ failureCode: null }, { failureCode: { not: MISMATCH } }] },
      ],
    },
  ],
});

export const questionSince = ({ kind, createdAt, expiresAt, deliveredAt }: WaitingRecord): Date =>
  deliveredAt ?? (kind === "RENEWAL" ? createdAt : expiresAt);

export const isOldQuestion = (record: WaitingRecord, now: Date): boolean =>
  questionSince(record) <= before(now, MS_PER_DAY);

export const isAskedEveryRun = (
  { kind, stage, createdAt, expiresAt }: WaitingRecord,
  now: Date,
): boolean => {
  const dayAgo = before(now, MS_PER_DAY);

  return (
    createdAt > dayAgo ||
    (stage === "CLAIMED" && kind === "RENEWAL") ||
    (stage === "OPEN" && expiresAt <= dayAgo)
  );
};

export const questionsWhere = (now: Date): Prisma.PurchaseWhereInput => {
  const dayAgo = before(now, MS_PER_DAY);

  return {
    AND: [
      unsettledWhere(now),
      {
        OR: [
          { createdAt: { gt: dayAgo } },
          { stage: "CLAIMED", kind: "RENEWAL" },
          { stage: "OPEN", expiresAt: { lte: dayAgo } },
          notAskedLately(now),
        ],
      },
    ],
  };
};

const readRunningInvoices = async (now: Date): Promise<string[]> => {
  const running = await prisma.transaction.findMany({
    where: { provider: "MONOBANK", periodEnd: { gt: now } },
    select: { providerTxId: true, kind: true },
  });
  const returned = new Set(
    running.filter(({ kind }) => kind === "REFUND").map(({ providerTxId }) => providerTxId),
  );

  return running
    .map(({ providerTxId }) => providerTxId)
    .filter((providerTxId) => !returned.has(providerTxId));
};

export const runningPaymentsWhere = async (now: Date): Promise<Prisma.PurchaseWhereInput> => ({
  stage: "PAID",
  deliveredAt: { not: null },
  providerRef: { in: await withMappedErrors(readRunningInvoices(now), "Payment") },
  ...notAskedLately(now),
});

export const readWaiting = (
  where: Prisma.PurchaseWhereInput,
  take: number,
): Promise<WaitingRecord[]> =>
  withMappedErrors(
    prisma.purchase.findMany({
      where,
      orderBy: [
        { checkedAt: { sort: "asc", nulls: "first" } },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      take,
      select: WAITING_SELECT,
    }),
    "Purchase",
  );

export const takeRecord = async (
  id: string,
  where: Prisma.PurchaseWhereInput,
  now: Date,
): Promise<Purchase | null> => {
  const { count } = await withMappedErrors(
    prisma.purchase.updateMany({ where: { AND: [{ id }, where] }, data: { checkedAt: now } }),
    "Purchase",
  );

  return count === 0
    ? null
    : withMappedErrors(prisma.purchase.findUnique({ where: { id } }), "Purchase");
};

export const letAskAgain = async (id: string, now: Date): Promise<void> => {
  await withMappedErrors(
    prisma.purchase.updateMany({
      where: { id },
      data: { checkedAt: before(now, ASKED_AGAIN_AFTER_MS) },
    }),
    "Purchase",
  );
};
