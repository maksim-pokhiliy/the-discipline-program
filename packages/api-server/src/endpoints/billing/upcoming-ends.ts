import { type BillingEmailKind, type Prisma, type Subscription } from "@prisma/client";

import { type Period, PeriodUnit } from "@repo/contracts/common";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { reportBillingProblem } from "./billing-report";
import { addPeriodInKyiv } from "./kyiv-calendar";
import { eventKeyOf } from "./owed-email";
import { oweEndsSoon, owePasswordReminder } from "./owed-email-events";
import { canDeriveLinks, hasNoPassword, holdPasswordInTx, WITHOUT_PASSWORD } from "./password-link";
import { lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { readPurchasesInTheWay } from "./purchase-in-the-way";
import { stopClosedProgram } from "./renewal-claim";
import { readRenewed } from "./renewal-reads";
import { isClosedForGood } from "./renewal-rules";
import { lockSubscription } from "./subscription-now";

const MAX_TOLD = 300;
const NOTICE_FAILED = "billing.subscription.notice_failed";
const NOTICE_PERIOD: Period = { periodCount: 3, periodUnit: PeriodUnit.DAY };

const upcomingEndSelect = (now: Date) =>
  ({
    id: true,
    userId: true,
    productId: true,
    currentPeriodEnd: true,
    transactions: {
      where: { kind: { not: "REFUND" }, periodEnd: { gt: now } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { periodStart: true, periodEnd: true },
    },
    emails: { select: { eventKey: true } },
  }) satisfies Prisma.SubscriptionSelect;

type UpcomingEnd = Prisma.SubscriptionGetPayload<{
  select: ReturnType<typeof upcomingEndSelect>;
}>;

type NoticeOfEnd = Extract<BillingEmailKind, "ENDS_SOON" | "PROGRAM_CLOSED" | "PASSWORD_REMINDER">;

type UpcomingList = {
  where: Prisma.SubscriptionWhereInput;
  isDue: (end: UpcomingEnd, now: Date) => boolean;
  write: (tx: TxClient, subscription: Subscription, now: Date) => Promise<boolean>;
};

const readUpcomingEnds = (
  client: Pick<TxClient, "subscription">,
  where: Prisma.SubscriptionWhereInput,
  now: Date,
): Promise<UpcomingEnd[]> =>
  client.subscription.findMany({
    where: {
      AND: [
        where,
        {
          provider: "MONOBANK",
          status: "ACTIVE",
          user: { deletedAt: null },
          currentPeriodEnd: { gt: now, lte: addPeriodInKyiv(now, NOTICE_PERIOD) },
        },
      ],
    },
    orderBy: [{ currentPeriodEnd: "asc" }, { id: "asc" }],
    select: upcomingEndSelect(now),
  });

const boughtBeyondNoticeMs = ({ currentPeriodEnd, transactions }: UpcomingEnd): number | null => {
  const endMs = currentPeriodEnd.getTime();
  const periodStart = transactions.find(
    ({ periodEnd }) => periodEnd?.getTime() === endMs,
  )?.periodStart;

  return periodStart ? endMs - addPeriodInKyiv(periodStart, NOTICE_PERIOD).getTime() : null;
};

const isNoticeDue = (end: UpcomingEnd, now: Date): boolean => {
  const beyondMs = boughtBeyondNoticeMs(end);
  const isShort = beyondMs !== null && beyondMs < 0;

  return !isShort || end.currentPeriodEnd.getTime() - now.getTime() <= MS_PER_DAY;
};

const isReminderDue =
  (silencedBy: NoticeOfEnd[]) =>
  (end: UpcomingEnd): boolean => {
    const { id, currentPeriodEnd: periodEnd, emails } = end;
    const beyondMs = boughtBeyondNoticeMs(end);
    const keys = silencedBy.map((kind) => eventKeyOf(id, { kind, periodEnd }));

    return (
      (beyondMs === null || beyondMs > 0) && !emails.some(({ eventKey }) => keys.includes(eventKey))
    );
  };

const stopWhenClosed = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<boolean> => {
  const { userId, productId } = subscription;
  const { product, plans, programs } = await readRenewed(tx, subscription);

  if (!isClosedForGood(product, programs)) {
    return false;
  }

  const inTheWay = await readPurchasesInTheWay(tx, userId, productId, plans, now);

  if (inTheWay.length > 0) {
    return false;
  }

  await stopClosedProgram(tx, subscription, now);

  return true;
};

const remind = async (tx: TxClient, subscription: Subscription, now: Date): Promise<boolean> => {
  await oweEndsSoon(tx, subscription, now);

  return true;
};

const hasStandingReminder = async (tx: TxClient, userId: string, now: Date): Promise<boolean> =>
  (await tx.billingEmail.findFirst({
    where: {
      kind: "PASSWORD_REMINDER",
      subscription: { userId },
      lapsesAt: { gt: now },
      OR: [{ settledAt: null }, { outcome: "SENT" }],
    },
    select: { id: true },
  })) !== null;

const remindOfPassword = async (
  tx: TxClient,
  subscription: Subscription,
  now: Date,
): Promise<boolean> => {
  const { userId } = subscription;
  const { product, programs } = await readRenewed(tx, subscription);

  if (isClosedForGood(product, programs) || (await hasStandingReminder(tx, userId, now))) {
    return false;
  }

  await holdPasswordInTx(tx, userId);

  if (!(await hasNoPassword(tx, userId))) {
    return false;
  }

  await owePasswordReminder(tx, subscription, now);

  return true;
};

const CLOSED_PROGRAMS: UpcomingList = {
  where: { autoRenew: true },
  isDue: isNoticeDue,
  write: stopWhenClosed,
};

const LAST_PERIODS: UpcomingList = {
  where: { autoRenew: false, canceledAt: null },
  isDue: isReminderDue(["ENDS_SOON", "PROGRAM_CLOSED"]),
  write: remind,
};

const AWAITED_PASSWORDS: UpcomingList = {
  where: { autoRenew: true, canceledAt: null, user: WITHOUT_PASSWORD },
  isDue: isReminderDue(["PASSWORD_REMINDER"]),
  write: remindOfPassword,
};

const readDue = async ({ where, isDue }: UpcomingList, now: Date): Promise<UpcomingEnd[]> =>
  (await withMappedErrors(readUpcomingEnds(prisma, where, now), "Subscription"))
    .filter((end) => isDue(end, now))
    .slice(0, MAX_TOLD);

const tellInTx = async (
  tx: TxClient,
  { id, userId, productId }: UpcomingEnd,
  { where, isDue, write }: UpcomingList,
  now: Date,
): Promise<boolean> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const subscription = await lockSubscription(tx, userId, productId);
  const [end] = await readUpcomingEnds(tx, { ...where, id }, now);

  return subscription !== null && end !== undefined && isDue(end, now)
    ? write(tx, subscription, now)
    : false;
};

const tell = (end: UpcomingEnd, list: UpcomingList, now: Date): Promise<boolean> =>
  withMappedErrors(
    prisma.$transaction((tx) => tellInTx(tx, end, list, now), TX_BUDGET_DEFAULT),
    "Subscription",
  );

const tellIfClosed = async (end: UpcomingEnd, now: Date): Promise<boolean> => {
  const { product, programs } = await withMappedErrors(readRenewed(prisma, end), "Subscription");

  if (!isClosedForGood(product, programs) || !(await tell(end, CLOSED_PROGRAMS, now))) {
    return false;
  }

  const { userId, productId } = end;

  logger.info("billing.renewal.program_closed", { userId, productId });

  return true;
};

const countTold = async (
  ends: UpcomingEnd[],
  tellOne: (end: UpcomingEnd) => Promise<boolean>,
): Promise<number> => {
  let told = 0;

  for (const end of ends) {
    try {
      told += (await tellOne(end)) ? 1 : 0;
    } catch (error) {
      reportBillingProblem(NOTICE_FAILED, { subscriptionId: end.id }, error);
    }
  }

  return told;
};

export const tellClosedPrograms = async (now: Date): Promise<number> =>
  countTold(await readDue(CLOSED_PROGRAMS, now), (end) => tellIfClosed(end, now));

const remindOfLastPeriods = async (now: Date): Promise<number> =>
  countTold(await readDue(LAST_PERIODS, now), (end) => tell(end, LAST_PERIODS, now));

const readAwaitedPasswords = async (now: Date): Promise<UpcomingEnd[]> => {
  try {
    return await readDue(AWAITED_PASSWORDS, now);
  } catch (error) {
    reportBillingProblem(NOTICE_FAILED, { kind: "PASSWORD_REMINDER" }, error);

    return [];
  }
};

const remindOfPasswords = async (now: Date): Promise<number> =>
  canDeriveLinks()
    ? countTold(await readAwaitedPasswords(now), (end) => tell(end, AWAITED_PASSWORDS, now))
    : 0;

export const remindOfEnds = async (now: Date): Promise<number> =>
  (await remindOfLastPeriods(now)) + (await remindOfPasswords(now));
