import { type Prisma, type PurchaseOrder } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { reportBillingProblem } from "./billing-report";
import { leaveWithoutEnd, pageEndOf, takeOrder } from "./order-record";
import { settleOrderReading } from "./order-settlement";
import {
  readStatus,
  type SettlementDeps,
  settlementFailureCodeOf,
  type SettlementTarget,
} from "./payment-confirmation";
import { PAGE_LIFE_MS } from "./purchase-claim";
import { EXPIRY_MARGIN_MS } from "./purchase-invoice";
import { NO_END } from "./purchase-mismatch";
import { askMonobank, findToldMessage, tryToSettle, type WorkResult } from "./purchase-work";
import { type ListResult } from "./reconciliation";
import {
  ASKED_AGAIN_AFTER_MS,
  before,
  DOUBT_LIFE_MS,
  isFirstOfItsDay,
} from "./reconciliation-lists";
import { readUnfinishedMessagesOfOrders, type UnfinishedMessage } from "./webhook-ledger";

const MAX_ORDERS = 50;
const ORDERS_MS = 30_000;
const PAGE_ASKED_AFTER_MS = PAGE_LIFE_MS + EXPIRY_MARGIN_MS;

type OrderWhere = Prisma.PurchaseOrderWhereInput;

type ListedOrder = Pick<PurchaseOrder, "id" | "createdAt" | "checkedAt"> & { where: OrderWhere };

type AskedOrder = PurchaseOrder & { providerRef: string };

type FailedQuestion = {
  order: Pick<PurchaseOrder, "id" | "createdAt" | "checkedAt">;
  error: unknown;
};

type OrderRun = { told: UnfinishedMessage[]; unanswered: FailedQuestion[] };

type AskOutcome = "DONE" | "FAILED" | "SKIPPED" | "OUTAGE" | "REFUSED";

const OPEN_PAGE = { stage: "OPEN", providerRef: { not: null } } satisfies OrderWhere;

const withoutEndWhere = (now: Date): OrderWhere => ({
  stage: "UNCONFIRMED",
  failureCode: NO_END,
  providerRef: { not: null },
  createdAt: { gt: before(now, DOUBT_LIFE_MS) },
  OR: [{ checkedAt: null }, { checkedAt: { lte: before(now, ASKED_AGAIN_AFTER_MS) } }],
});

const listOrders = async (told: UnfinishedMessage[], now: Date): Promise<ListedOrder[]> => {
  const withoutEnd = withoutEndWhere(now);
  const groups: OrderWhere[] = [
    { stage: { not: "PAID" }, id: { in: told.map(({ purchaseId }) => purchaseId) } },
    { ...OPEN_PAGE, createdAt: { lte: before(now, PAGE_ASKED_AFTER_MS) } },
    withoutEnd,
  ];
  const listed: ListedOrder[] = [];

  for (const where of groups) {
    const orders = await withMappedErrors(
      prisma.purchaseOrder.findMany({
        where: { AND: [where, { id: { notIn: listed.map(({ id }) => id) } }] },
        orderBy: [
          { checkedAt: { sort: "asc", nulls: "first" } },
          { createdAt: "asc" },
          { id: "asc" },
        ],
        take: MAX_ORDERS + 1 - listed.length,
        select: { id: true, createdAt: true, checkedAt: true },
      }),
      "Purchase order",
    );

    listed.push(...orders.map((order) => ({ ...order, where })));
  }

  return listed;
};

const targetOf = (order: AskedOrder, told: UnfinishedMessage[]): SettlementTarget => {
  const message = findToldMessage(order, told);

  return {
    purchaseId: order.id,
    providerRef: order.providerRef,
    toldStatus: message?.toldStatus ?? null,
    toldReturnedCents: message?.toldReturnedCents ?? 0,
  };
};

const settleByBank = async (
  deps: SettlementDeps,
  order: AskedOrder,
  told: UnfinishedMessage[],
): Promise<WorkResult> => {
  const read = await askMonobank(() => readStatus(deps, order.providerRef));

  return read.kind === "ANSWERED"
    ? tryToSettle(() => settleOrderReading(deps, order, targetOf(order, told), read.answer))
    : read;
};

const isDayPastItsHour = (order: PurchaseOrder, now: Date): boolean =>
  pageEndOf(order) <= before(now, MS_PER_DAY);

const isWithoutEnd = (result: WorkResult): boolean =>
  result.kind === "SETTLED"
    ? result.outcome === "NOTHING_DUE"
    : result.kind === "REJECTED" || result.kind === "UNREADABLE";

const leaveToPerson = async (orderId: string): Promise<void> => {
  if (await leaveWithoutEnd(orderId)) {
    reportBillingProblem(
      "billing.order.page_without_end",
      { orderId },
      new InternalServerError("The payment page of an order has no end a day after its hour"),
    );
  }
};

export const reportFailedQuestion = (
  { order, error }: FailedQuestion,
  now: Date,
  isAlreadyTold = false,
): void => {
  const { id: orderId, checkedAt } = order;

  if (isFirstOfItsDay(pageEndOf(order), checkedAt, now) && !isAlreadyTold) {
    reportBillingProblem("billing.order.question_failed", { orderId }, error);
  } else {
    logger.warn("billing.order.question_failed", { orderId, code: settlementFailureCodeOf(error) });
  }
};

const askAbout = async (
  deps: SettlementDeps,
  listed: ListedOrder,
  order: AskedOrder,
  { told, unanswered }: OrderRun,
): Promise<AskOutcome> => {
  const result = await settleByBank(deps, order, told);
  const isOld = isDayPastItsHour(order, deps.now());

  if (order.stage === "OPEN" && isOld && isWithoutEnd(result)) {
    await leaveToPerson(order.id);

    return "DONE";
  }

  if (result.kind === "SETTLED") {
    return "DONE";
  }

  const failed = { order: listed, error: result.error };

  if (result.kind !== "OUTAGE" && result.kind !== "REFUSED") {
    reportFailedQuestion(failed, deps.now());

    return "FAILED";
  }

  unanswered.push(failed);

  return isOld ? "FAILED" : result.kind;
};

const askOne = async (
  deps: SettlementDeps,
  listed: ListedOrder,
  run: OrderRun,
): Promise<AskOutcome> => {
  const { id, where } = listed;

  try {
    const order = await takeOrder(id, where, deps.now());

    if (order === null) {
      return "SKIPPED";
    }

    const providerRef = order.providerRef ?? findToldMessage(order, run.told)?.providerRef;

    return providerRef === undefined
      ? "SKIPPED"
      : await askAbout(deps, listed, { ...order, providerRef }, run);
  } catch (error) {
    reportFailedQuestion({ order: listed, error }, deps.now());

    return "FAILED";
  }
};

const askAll = async (
  deps: SettlementDeps,
  run: OrderRun,
  startedAt: Date,
): Promise<ListResult> => {
  const deadline = new Date(startedAt.getTime() + ORDERS_MS);
  const listed = await listOrders(run.told, startedAt);
  const result = { done: 0, failed: 0 };

  for (const order of listed.slice(0, MAX_ORDERS)) {
    if (deps.now() >= deadline) {
      return { ...result, stoppedBy: "TIME" };
    }

    const outcome = await askOne(deps, order, run);

    result.done += outcome === "DONE" ? 1 : 0;
    result.failed += outcome === "DONE" || outcome === "SKIPPED" ? 0 : 1;

    if (outcome === "OUTAGE" || outcome === "REFUSED") {
      return { ...result, stoppedBy: outcome };
    }
  }

  return { ...result, stoppedBy: listed.length > MAX_ORDERS ? "LIMIT" : null };
};

export const askOpenOrders = async (deps: SettlementDeps): Promise<ListResult> => {
  const startedAt = deps.now();
  const run: OrderRun = { told: await readUnfinishedMessagesOfOrders(), unanswered: [] };
  const result = await askAll(deps, run, startedAt);
  const { stoppedBy } = result;
  const isOutageTold = stoppedBy === "OUTAGE" || stoppedBy === "REFUSED";

  for (const failed of run.unanswered) {
    reportFailedQuestion(failed, deps.now(), isOutageTold);
  }

  if (stoppedBy === "LIMIT" || stoppedBy === "TIME") {
    reportBillingProblem(
      "billing.run.orders_left",
      {},
      new InternalServerError("The billing run left orders without a question"),
    );
  }

  return result;
};
