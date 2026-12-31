import { type Purchase } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { MS_PER_DAY } from "../../utils/date-helpers";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { findChargeInStatement } from "./charge-question";
import { endConfirmation } from "./confirmation-page";
import { readStatus, type SettlementDeps } from "./payment-confirmation";
import { movePurchase } from "./purchase-claim";
import { NO_END } from "./purchase-mismatch";
import {
  askMonobank,
  deliverPaid,
  findWork,
  settleAnswer,
  type SettleWork,
  type WorkResult,
} from "./purchase-work";
import {
  before,
  isAskedEveryRun,
  isOldQuestion,
  letAskAgain,
  questionSince,
  questionsWhere,
  readWaiting,
  runningPaymentsWhere,
  takeRecord,
  type WaitingRecord,
} from "./reconciliation-lists";
import { holdInvoice } from "./renewal-invoice";
import { closeUnfoundCharge, isChargeAwaited, leaveChargeToPerson } from "./renewal-outcome";
import { isConfirmationOver } from "./renewal-rules";
import {
  finishEventsOfPurchase,
  finishUnknownEvents,
  passEventsToPurchases,
  readUnfinishedMessages,
  type UnfinishedMessage,
} from "./webhook-ledger";

const MAX_QUESTIONS = 100;
const MAX_REFUND_CHECKS = 50;

export type RunStop = "OUTAGE" | "REFUSED" | "LIMIT" | "TIME" | null;

export type ListResult = { done: number; failed: number; stoppedBy: RunStop };

export type RunBudget = { deadline: Date };

type AskedList = {
  where: Parameters<typeof readWaiting>[0];
  limit: number;
  isAskedNextRun: typeof isAskedEveryRun;
  isObstacleTold: boolean;
};

type Answer = WorkResult | { kind: "NOT_IN_STATEMENT"; isCertain: boolean };

type AskOutcome = "DONE" | "FAILED" | "SKIPPED" | "OUTAGE" | "REFUSED";

const NOTHING_DUE: Answer = { kind: "SETTLED", outcome: "NOTHING_DUE" };

const settleByStatus = async (deps: SettlementDeps, work: SettleWork): Promise<Answer> => {
  const read = await askMonobank(() => readStatus(deps, work.target.providerRef));

  if (read.kind !== "ANSWERED") {
    return read;
  }

  const target = { ...work.target, isPageLeftOnMismatch: true };

  return settleAnswer(deps, { ...work, target }, read.answer);
};

const settleByStatement = async (
  deps: SettlementDeps,
  charge: Purchase,
  unfinished: UnfinishedMessage[],
): Promise<Answer> => {
  const search = await askMonobank(() => findChargeInStatement(deps.payment, charge));

  if (search.kind !== "ANSWERED") {
    return search;
  }

  if (search.answer.kind === "ABSENT") {
    return { kind: "NOT_IN_STATEMENT", isCertain: search.answer.isCertain };
  }

  const { providerRef } = search.answer;

  await holdInvoice(charge.id, providerRef);

  const work = await findWork({ ...charge, providerRef }, unfinished);

  return work?.kind === "settle" ? settleByStatus(deps, work) : NOTHING_DUE;
};

const askAboutPageOver = async (deps: SettlementDeps, page: Purchase): Promise<Answer> => {
  const end = await endConfirmation(deps, page);

  return "error" in end ? end : NOTHING_DUE;
};

const askAbout = async (deps: SettlementDeps, record: Purchase): Promise<Answer> => {
  if (isConfirmationOver(record, deps.now())) {
    return askAboutPageOver(deps, record);
  }

  const unfinished = await readUnfinishedMessages(record.userId);
  const work = await findWork(record, unfinished);

  if (work !== null) {
    return work.kind === "deliver" ? deliverPaid(deps, record) : settleByStatus(deps, work);
  }

  if (record.kind === "RENEWAL" && isChargeAwaited(record.stage)) {
    return settleByStatement(deps, record, unfinished);
  }

  await finishEventsOfPurchase(record.id, deps.now(), deps.now());

  return NOTHING_DUE;
};

const isOverdue = (record: Purchase, now: Date): boolean =>
  record.stage === (record.kind === "RENEWAL" ? "CLAIMED" : "OPEN") && isOldQuestion(record, now);

const leavePageToPerson = async ({ id, providerRef }: Purchase): Promise<void> => {
  const isMoved =
    providerRef !== null &&
    (await movePurchase(id, {
      from: "OPEN",
      providerRef,
      to: { stage: "UNCONFIRMED", failureCode: NO_END },
    }));

  if (isMoved) {
    reportBillingProblem(
      "billing.purchase.page_without_end",
      { purchaseId: id },
      new InternalServerError("A payment page has no end a day after its hour"),
    );
  }
};

const isWithoutEnd = (answer: Answer): boolean =>
  answer.kind === "SETTLED"
    ? answer.outcome === "NOTHING_DUE"
    : answer.kind === "REJECTED" ||
      answer.kind === "UNREADABLE" ||
      answer.kind === "NOT_IN_STATEMENT";

const giveUpWhenOverdue = async (record: Purchase, answer: Answer, now: Date): Promise<boolean> => {
  if (!isOverdue(record, now) || !isWithoutEnd(answer)) {
    return false;
  }

  if (record.kind !== "RENEWAL") {
    await leavePageToPerson(record);
  } else if (answer.kind === "NOT_IN_STATEMENT" && answer.isCertain) {
    await closeUnfoundCharge(record);
  } else {
    await leaveChargeToPerson(record);
  }

  return true;
};

const daysOf = (waiting: WaitingRecord, instant: Date): number =>
  Math.floor((instant.getTime() - questionSince(waiting).getTime()) / MS_PER_DAY);

const reportFailure = (
  waiting: WaitingRecord,
  error: unknown,
  now: Date,
  isAlreadyTold = false,
): void => {
  const { id: purchaseId, checkedAt } = waiting;
  const age = daysOf(waiting, now);
  const isFirstToday = checkedAt === null || daysOf(waiting, checkedAt) < age;

  if (age > 0 && isFirstToday && !isAlreadyTold) {
    reportBillingProblem("billing.recovery.failed", { purchaseId }, error);
  } else {
    logger.warn("billing.recovery.failed", { purchaseId, code: failureCodeOf(error) });
  }
};

const askOne = async (
  deps: SettlementDeps,
  waiting: WaitingRecord,
  { where, isAskedNextRun, isObstacleTold }: AskedList,
): Promise<AskOutcome> => {
  const { id } = waiting;

  try {
    const record = await takeRecord(id, where, deps.now());

    if (record === null) {
      return "SKIPPED";
    }

    const answer = await askAbout(deps, record);

    if (await giveUpWhenOverdue(record, answer, deps.now())) {
      return "DONE";
    }

    if (answer.kind === "SETTLED" || answer.kind === "NOT_IN_STATEMENT") {
      return "DONE";
    }

    const now = deps.now();
    const obstacle = answer.kind === "OUTAGE" || answer.kind === "REFUSED" ? answer.kind : null;

    reportFailure(waiting, answer.error, now, obstacle !== null && isObstacleTold);

    if (obstacle !== null && !isOldQuestion(waiting, now)) {
      if (!isAskedNextRun(waiting, now)) {
        await letAskAgain(id, now);
      }

      return obstacle;
    }
  } catch (error) {
    reportFailure(waiting, error, deps.now());
  }

  return "FAILED";
};

const askAll = async (
  deps: SettlementDeps,
  { deadline }: RunBudget,
  list: AskedList,
): Promise<ListResult> => {
  const waiting = await readWaiting(list.where, list.limit + 1);
  const listedAt = deps.now();
  const asked = waiting.slice(0, list.limit);
  const result = { done: 0, failed: 0 };

  for (const record of [
    ...asked.filter((one) => !isOldQuestion(one, listedAt)),
    ...asked.filter((one) => isOldQuestion(one, listedAt)),
  ]) {
    if (deps.now() >= deadline) {
      return { ...result, stoppedBy: "TIME" };
    }

    const outcome = await askOne(deps, record, list);

    result.done += outcome === "DONE" ? 1 : 0;
    result.failed += outcome === "DONE" || outcome === "SKIPPED" ? 0 : 1;

    if (outcome === "OUTAGE" || outcome === "REFUSED") {
      return { ...result, stoppedBy: outcome };
    }
  }

  return { ...result, stoppedBy: waiting.length > list.limit ? "LIMIT" : null };
};

export const askOpenQuestions = async (
  deps: SettlementDeps,
  budget: RunBudget,
): Promise<ListResult> => {
  const now = deps.now();

  await finishUnknownEvents(before(now, MS_PER_DAY), now);
  await passEventsToPurchases();

  return askAll(deps, budget, {
    where: questionsWhere(now),
    limit: MAX_QUESTIONS,
    isAskedNextRun: isAskedEveryRun,
    isObstacleTold: false,
  });
};

export const checkRunningPayments = async (
  deps: SettlementDeps,
  budget: RunBudget,
  isObstacleTold = false,
): Promise<ListResult> =>
  askAll(deps, budget, {
    where: await runningPaymentsWhere(deps.now()),
    limit: MAX_REFUND_CHECKS,
    isAskedNextRun: () => false,
    isObstacleTold,
  });
