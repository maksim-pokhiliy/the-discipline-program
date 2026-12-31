import { type Subscription } from "@prisma/client";

import { BadGatewayError, InternalServerError, PaymentsUnavailableError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { PaymentPort } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { type RenewalObstacle } from "./charge-call";
import { type SendBillingEmail } from "./email-sender-lazy";
import { type EmailSendingDeps, sendOwedEmails } from "./email-sending";
import { askOpenOrders } from "./order-questions";
import { type SettlementDeps } from "./payment-confirmation";
import {
  askOpenQuestions,
  checkRunningPayments,
  type ListResult,
  type RunBudget,
  type RunStop,
} from "./reconciliation";
import { attemptRenewal, type RenewalAttempt, type RenewalOutcome } from "./renewal";
import { putOff, SOON_MS } from "./renewal-claim";
import { chargeDueWhere } from "./renewal-rules";
import { endDueSubscriptions, stopDeletedAthletes } from "./subscription-end";
import { remindOfEnds, tellClosedPrograms } from "./upcoming-ends";

const RUN_MS = 150_000;
const QUESTIONS_MS = 100_000;
const EMAILS_MS = 60_000;
const LAST_EMAIL_MS = 270_000;
const MAX_CHARGES = 100;
const MAX_EMAILS = 100;
const MAX_REFUSALS = 5;

type ChargeCount = "paid" | "declined" | "notTaken" | "unanswered" | "notCharged";

type ChargeList = ListResult & Record<ChargeCount, number>;

export type BillingRunReport = {
  isPaymentsAvailable: boolean;
  stopped: number;
  ended: number;
  questions: ListResult;
  charges: ChargeList;
  refundChecks: ListResult;
  orders: ListResult;
  notices: number;
  reminders: number;
  emails: ListResult;
};

export type BillingRunDeps = {
  getPayment: () => PaymentPort;
  sendEmail: SendBillingEmail;
  now?: (() => Date) | undefined;
};

export type BillingRunApi = {
  run(): Promise<BillingRunReport>;
};

type ProviderWork = Pick<BillingRunReport, "questions" | "charges" | "refundChecks" | "orders">;

type SubscriptionToCharge = Pick<Subscription, "id" | "userId" | "productId" | "nextChargeAt">;

const NOTHING_DONE: ListResult = { done: 0, failed: 0, stoppedBy: null };

const NOTHING_CHARGED: ChargeList = {
  ...NOTHING_DONE,
  paid: 0,
  declined: 0,
  notTaken: 0,
  unanswered: 0,
  notCharged: 0,
};

const COUNT_BY_OUTCOME: Record<RenewalOutcome["kind"], ChargeCount> = {
  PAID: "paid",
  DECLINED: "declined",
  NOT_TAKEN: "notTaken",
  UNANSWERED: "unanswered",
  NOT_CHARGED: "notCharged",
};

const readSubscriptionsToCharge = (now: Date): Promise<SubscriptionToCharge[]> =>
  withMappedErrors(
    prisma.subscription.findMany({
      where: chargeDueWhere(now),
      orderBy: [
        { nextChargeAt: { sort: "asc", nulls: "first" } },
        { currentPeriodEnd: "asc" },
        { id: "asc" },
      ],
      take: MAX_CHARGES + 1,
      select: { id: true, userId: true, productId: true, nextChargeAt: true },
    }),
    "Subscription",
  );

const putBack = async ({ id, nextChargeAt }: SubscriptionToCharge, now: Date): Promise<void> => {
  try {
    await putOff(prisma, { id, nextChargeAt }, now, SOON_MS);
  } catch (error) {
    logger.warn("billing.renewal.not_put_back", { subscriptionId: id, code: failureCodeOf(error) });
  }
};

const tryRenewal = async (
  deps: SettlementDeps,
  due: SubscriptionToCharge,
): Promise<RenewalAttempt | null> => {
  try {
    return await attemptRenewal(deps, due);
  } catch (error) {
    const { id: subscriptionId, userId, productId } = due;

    reportBillingProblem("billing.renewal.failed", { subscriptionId, userId, productId }, error);
    await putBack(due, deps.now());

    return null;
  }
};

const stopAfter = (obstacle: RenewalObstacle | null, refusals: number): RunStop => {
  if (obstacle === "REJECTED") {
    return refusals < MAX_REFUSALS ? null : "LIMIT";
  }

  return obstacle;
};

const isStoppedByMonobank = ({ stoppedBy }: Pick<ListResult, "stoppedBy">): boolean =>
  stoppedBy === "OUTAGE" || stoppedBy === "REFUSED";

const chargeDueSubscriptions = async (
  deps: SettlementDeps,
  { deadline }: RunBudget,
): Promise<ChargeList> => {
  const due = await readSubscriptionsToCharge(deps.now());
  const charges = { ...NOTHING_CHARGED };
  let refusals = 0;

  for (const subscription of due.slice(0, MAX_CHARGES)) {
    if (deps.now() >= deadline) {
      return { ...charges, stoppedBy: "TIME" };
    }

    const attempt = await tryRenewal(deps, subscription);

    if (attempt === null) {
      charges.failed += 1;
      continue;
    }

    const { outcome, obstacle } = attempt;

    charges.done += 1;
    charges[COUNT_BY_OUTCOME[outcome.kind]] += 1;
    refusals += obstacle === "REJECTED" ? 1 : 0;

    const stoppedBy = stopAfter(obstacle, refusals);

    if (outcome.kind === "NOT_CHARGED" && isStoppedByMonobank({ stoppedBy })) {
      await putBack(subscription, deps.now());
    }

    if (stoppedBy !== null) {
      return { ...charges, stoppedBy };
    }
  }

  return { ...charges, stoppedBy: due.length > MAX_CHARGES ? "LIMIT" : null };
};

const findPayment = (getPayment: BillingRunDeps["getPayment"]): PaymentPort | null => {
  try {
    return getPayment();
  } catch (error) {
    if (error instanceof PaymentsUnavailableError) {
      return null;
    }

    throw error;
  }
};

const skipProvider = async (now: Date): Promise<ProviderWork> => {
  const due = await withMappedErrors(
    prisma.subscription.findFirst({ where: chargeDueWhere(now), select: { id: true } }),
    "Subscription",
  );

  if (due !== null) {
    reportBillingProblem("billing.run.payments_unavailable", {}, new PaymentsUnavailableError());
  }

  return {
    questions: NOTHING_DONE,
    charges: NOTHING_CHARGED,
    refundChecks: NOTHING_DONE,
    orders: NOTHING_DONE,
  };
};

const reportStops = (lists: ListResult[]): void => {
  if (lists.some(({ stoppedBy }) => stoppedBy === "OUTAGE")) {
    reportBillingProblem(
      "billing.run.provider_unavailable",
      {},
      new BadGatewayError("monobank did not answer the billing run"),
    );
  }

  if (lists.some(({ stoppedBy }) => stoppedBy === "REFUSED")) {
    reportBillingProblem(
      "billing.run.provider_refused",
      {},
      new InternalServerError("monobank refused the merchant token of the billing run"),
    );
  }
};

const workWithProvider = async (deps: SettlementDeps, startedAt: Date): Promise<ProviderWork> => {
  const budget = { deadline: new Date(startedAt.getTime() + RUN_MS) };
  const questions = await askOpenQuestions(deps, {
    deadline: new Date(startedAt.getTime() + QUESTIONS_MS),
  });
  const charges = isStoppedByMonobank(questions)
    ? { ...NOTHING_CHARGED, stoppedBy: questions.stoppedBy }
    : await chargeDueSubscriptions(deps, budget);
  const refundChecks = await checkRunningPayments(deps, budget, isStoppedByMonobank(charges));

  const stopped = [questions, charges, refundChecks].find(isStoppedByMonobank);
  const orders =
    stopped === undefined
      ? await askOpenOrders(deps)
      : { ...NOTHING_DONE, stoppedBy: stopped.stoppedBy };

  reportStops([questions, charges, refundChecks, orders]);

  return { questions, charges, refundChecks, orders };
};

const sendEmails = async (deps: EmailSendingDeps, startedAt: Date): Promise<ListResult> => {
  const deadline = new Date(
    Math.min(deps.now().getTime() + EMAILS_MS, startedAt.getTime() + LAST_EMAIL_MS),
  );

  try {
    return await sendOwedEmails(deps, { limit: MAX_EMAILS, deadline, isFirstTryOnly: false });
  } catch (error) {
    reportBillingProblem("billing.email.failed", {}, error);

    return NOTHING_DONE;
  }
};

const runBilling = async ({
  getPayment,
  sendEmail,
  now,
}: Pick<BillingRunDeps, "getPayment"> & EmailSendingDeps): Promise<BillingRunReport> => {
  const startedAt = now();
  const stopped = await stopDeletedAthletes(now());
  const notices = await tellClosedPrograms(now());
  const ended = await endDueSubscriptions(now());
  const reminders = await remindOfEnds(now());
  const payment = findPayment(getPayment);

  const work =
    payment === null
      ? await skipProvider(now())
      : await workWithProvider({ payment, now }, startedAt);
  const report = {
    isPaymentsAvailable: payment !== null,
    stopped,
    notices,
    ended,
    reminders,
    ...work,
    emails: await sendEmails({ sendEmail, now }, startedAt),
  };

  logger.info("billing.run.completed", report);

  return report;
};

export const createBillingRunApi = ({
  getPayment,
  sendEmail,
  now = () => new Date(),
}: BillingRunDeps): BillingRunApi => ({
  run: () => runBilling({ getPayment, sendEmail, now }),
});
