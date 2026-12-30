import {
  type ChargeStarter,
  type Purchase,
  type PurchaseStage,
  type Subscription,
  type Transaction,
} from "@prisma/client";

import { type RetryChargeResponse } from "@repo/contracts/billing/subscription";
import { baseEnv } from "@repo/env/base";

import { createBillingRetryApi } from "../endpoints/billing/own-charge";

import { type BillingFixtureIds } from "./billing-helpers";
import { listRenewals, readRow } from "./billing-run-fixtures";
import { type Outcome, outcomeOf } from "./concurrency";
import { type LedgerInvoice } from "./fake-payment";
import { cleanupRaw } from "./helpers";
import { type InvoicedPurchase } from "./payment-fixtures";
import { MS_PER_HOUR, PURCHASE_NOW, type PurchaseStand } from "./purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createRenewalRecord,
  createSubscriber,
  GRACE_MS,
  REPEAT_MS,
  type Subscriber,
} from "./renewal-fixtures";

export const PAGE_HOUR_MS = MS_PER_HOUR;
export const GRACE_AGE_MS = 2 * MS_PER_HOUR;
export const GRACE_OPENED_AT = after(PURCHASE_NOW, -GRACE_AGE_MS);
export const REPEAT_AT = after(GRACE_OPENED_AT, REPEAT_MS);
export const GRACE_ENDS_AT = after(GRACE_OPENED_AT, GRACE_MS);
export const PAID_ONWARDS_TO = new Date("2027-04-07T09:00:00.000Z");
export const RETURN_ADDRESS = new URL(
  "/athlete/profile",
  baseEnv.NEXT_PUBLIC_PLATFORM_URL,
).toString();

export const PROCESSING_409 = { kind: "refused", statusCode: 409, code: "PAYMENT_PROCESSING" };

type SubscriberOptions = NonNullable<Parameters<typeof createSubscriber>[1]>;

export const createInGrace = (
  ids: BillingFixtureIds,
  options: SubscriberOptions = {},
): Promise<Subscriber> =>
  createSubscriber(ids, { form: "in-grace", endsAt: GRACE_OPENED_AT, ...options });

export const retry = async (stand: PurchaseStand): Promise<RetryChargeResponse> => {
  const { payment, clock, buyer } = stand;
  const { id } = await readRow(stand);

  return createBillingRetryApi({ getPayment: () => payment.port, now: clock.now }).retry(
    buyer.id,
    id,
  );
};

export const retryOutcome = (stand: PurchaseStand): Promise<Outcome<RetryChargeResponse>> =>
  outcomeOf(retry(stand));

export const openConfirmation = async (
  stand: PurchaseStand,
): Promise<Extract<RetryChargeResponse, { outcome: "CONFIRM" }>> => {
  challengeCharges(stand);

  const answer = await retry(stand);

  if (answer.outcome !== "CONFIRM") {
    throw new Error(`the attempt was to be confirmed and is ${answer.outcome}`);
  }

  return answer;
};

export const challengeCharges = (
  { payment }: Pick<PurchaseStand, "payment">,
  status: LedgerInvoice["status"] = "PROCESSING",
): void => {
  payment.hooks.onCharge = async (invoice) => {
    invoice.status = status;

    return { challengeUrl: invoice.pageUrl };
  };
};

export const endPagesOnRemoval = (
  { payment }: Pick<PurchaseStand, "payment">,
  status: "EXPIRED" | "FAILED" = "EXPIRED",
): void => {
  payment.hooks.onRemove = async (invoice) => {
    if (invoice.status !== "SUCCEEDED") {
      invoice.status = status;
    }
  };
};

export const createConfirmationPage = async (
  stand: PurchaseStand,
  { endsInMs = 0, startedBy = "ATHLETE" }: { endsInMs?: number; startedBy?: ChargeStarter } = {},
): Promise<InvoicedPurchase> => {
  const { purchase, invoice } = await createInvoicedRenewal(stand, {
    ageMs: PAGE_HOUR_MS - endsInMs,
    purchase: { startedBy, expiresAt: after(stand.clock.now(), endsInMs) },
  });

  return {
    invoice,
    purchase: await cleanupRaw.purchase.update({
      where: { id: purchase.id },
      data: { pageUrl: invoice.pageUrl },
    }),
  };
};

export const createClosedCharges = async (
  stand: PurchaseStand,
  codes: string[],
  { startedBy = "ATHLETE", ageMs = MS_PER_HOUR }: Partial<ClosedCharge> = {},
): Promise<Purchase[]> => {
  const closed: Purchase[] = [];

  for (const [place, failureCode] of codes.entries()) {
    closed.push(
      await createRenewalRecord(stand, {
        stage: "CLOSED",
        failureCode,
        ageMs: ageMs - place,
        purchase: { startedBy },
      }),
    );
  }

  return closed;
};

type ClosedCharge = { startedBy: ChargeStarter | null; ageMs: number };

export const createOwnRecord = (
  stand: PurchaseStand,
  stage: PurchaseStage,
  options: { ageMs?: number; startedBy?: ChargeStarter | null } = {},
): Promise<Purchase> => {
  const { ageMs = 0, startedBy = "ATHLETE" } = options;

  return createRenewalRecord(stand, { stage, ageMs, purchase: { startedBy } });
};

export const invoiceOfLastCharge = async (stand: PurchaseStand): Promise<LedgerInvoice> =>
  stand.payment.invoiceFor((await listRenewals(stand)).at(-1)?.id ?? "");

export const withoutUpdatedAt = ({
  updatedAt: _updatedAt,
  ...row
}: Subscription): Omit<Subscription, "updatedAt"> => row;

export const periodOf = ({
  periodStart,
  periodEnd,
}: Transaction): Pick<Transaction, "periodStart" | "periodEnd"> => ({ periodStart, periodEnd });

export const isAthleteLockFree = async ({
  buyer,
}: Pick<PurchaseStand, "buyer">): Promise<boolean | undefined> => {
  const [answer] = await cleanupRaw.$queryRaw<{ isFree: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(hashtext(${`billing-purchase:${buyer.id}`})) AS "isFree"`;

  return answer?.isFree;
};
