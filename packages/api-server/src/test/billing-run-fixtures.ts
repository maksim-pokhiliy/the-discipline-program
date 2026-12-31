import { type Purchase, type Subscription, type Transaction } from "@prisma/client";

import { type AppError, TimeoutError } from "@repo/errors";

import { type BillingRunReport, createBillingRunApi } from "../endpoints/billing/billing-run";
import { encryptCardToken } from "../endpoints/billing/card-token-cipher";
import { attemptRenewal, type RenewalOutcome } from "../endpoints/billing/renewal";
import { isSubscriptionOpen } from "../endpoints/billing/subscription-now";
import { createMonobankAdapter } from "../infrastructure/payment";
import {
  captureAppError,
  jsonResponse,
  makeAdapterConfig,
  makeChargeInput,
  textResponse,
} from "../infrastructure/payment/__fixtures__/monobank-fixtures";
import { type PaymentPort } from "../infrastructure/payment/port";

import { type BillingFixtureIds, createTrackedBuyer, PASSWORD_HASH } from "./billing-helpers";
import { type BillingObservers } from "./billing-observers";
import { createFakeEmail, type FakeEmail } from "./fake-email";
import { failInvoice, payInvoice } from "./fake-payment";
import { cleanupRaw } from "./helpers";
import { CARD_TOKEN, listTransactions, readSubscriptionTo } from "./payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW, type PurchaseStand } from "./purchase-stand";
import {
  createInvoicedRenewal,
  createRenewalRecord,
  createRenewingSubscription,
  createSubscriber,
  type RenewingOptions,
  REPEAT_MS,
} from "./renewal-fixtures";
import { createProductOnSale, listPurchases } from "./storefront-fixtures";

const FOUR_WEEKS_MS = 28 * MS_PER_DAY;
const OK = 200;
const BAD_REQUEST = 400;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const TOO_MANY_REQUESTS = 429;
const SERVER_FAILURE = 500;
const BANK_REFUSAL = { errCode: "1001", errText: "synthetic refusal" };

export const DECLINED_BY_BANK = "59";

export const runOf = (
  { payment, clock }: Pick<PurchaseStand, "payment" | "clock">,
  { sendEmail }: Pick<FakeEmail, "sendEmail"> = createFakeEmail(),
) => createBillingRunApi({ getPayment: () => payment.port, sendEmail, now: clock.now }).run();

export const renew = async ({
  payment,
  clock,
  buyer,
  onSale,
}: PurchaseStand): Promise<RenewalOutcome> => {
  const { outcome } = await attemptRenewal(
    { payment: payment.port, now: clock.now },
    { userId: buyer.id, productId: onSale.product.id },
  );

  return outcome;
};

export const runHourly = async (
  stand: Pick<PurchaseStand, "payment" | "clock">,
  hours: number,
  mail?: Pick<FakeEmail, "sendEmail">,
): Promise<BillingRunReport[]> => {
  const reports: BillingRunReport[] = [];

  for (let hour = 0; hour < hours; hour++) {
    stand.clock.advance(MS_PER_HOUR);
    reports.push(await runOf(stand, mail));
  }

  return reports;
};

export const readRow = async ({ buyer, onSale }: PurchaseStand): Promise<Subscription> => {
  const row = await readSubscriptionTo(buyer.id, onSale);

  if (row === null) {
    throw new Error("the subscriber has no subscription");
  }

  return row;
};

export const withoutPause = ({
  nextChargeAt: _nextChargeAt,
  updatedAt: _updatedAt,
  ...row
}: Subscription): Omit<Subscription, "nextChargeAt" | "updatedAt"> => row;

export const isOpenAt = (row: Subscription, now: Date): boolean => isSubscriptionOpen(row, now);

export const listRenewals = async ({ buyer }: PurchaseStand): Promise<Purchase[]> =>
  (await listPurchases(buyer.id)).filter(({ kind }) => kind === "RENEWAL");

export const listRenewalPayments = async ({ buyer }: PurchaseStand): Promise<Transaction[]> =>
  (await listTransactions(buyer.id)).filter(({ kind }) => kind === "RENEWAL");

export const countCharges = ({ payment }: Pick<PurchaseStand, "payment">): number =>
  payment.countCalls("chargeStoredCard");

export const payCharges = ({ payment, clock }: PurchaseStand): void => {
  payment.hooks.onCharge = async (invoice) => payInvoice(invoice, clock.now());
};

export const declineCharges = (
  { payment, clock }: PurchaseStand,
  code: string | null = DECLINED_BY_BANK,
): void => {
  payment.hooks.onCharge = async (invoice) => failInvoice(invoice, clock.now(), code);
};

const adapterWith = (fetch: typeof globalThis.fetch): PaymentPort =>
  createMonobankAdapter(makeAdapterConfig({ fetch }));

const errorOfAdapter = (fetch: typeof globalThis.fetch): Promise<AppError> =>
  captureAppError(adapterWith(fetch).chargeStoredCard(makeChargeInput()));

export const errorOfReply = (status: number, body: unknown = BANK_REFUSAL): Promise<AppError> =>
  errorOfAdapter(async () => jsonResponse(status, body));

export const answerChargesWith = (
  { payment }: Pick<PurchaseStand, "payment">,
  fetch: typeof globalThis.fetch,
): void => {
  payment.hooks.beforeCharge = async (input) => {
    await adapterWith(fetch).chargeStoredCard(input);
  };
};

type FailureCase = [name: string, toError: () => Promise<AppError>];

export const OUTAGES: FailureCase[] = [
  ["a timeout", async () => new TimeoutError("monobank did not answer in time")],
  [
    "no connection",
    () =>
      errorOfAdapter(async () => {
        throw new TypeError("fetch failed");
      }),
  ],
  ["a 429", () => errorOfReply(TOO_MANY_REQUESTS)],
  ["a 500", () => errorOfReply(SERVER_FAILURE)],
];

export const UNREADABLE_ANSWER: FailureCase = [
  "an answer nobody can read",
  () => errorOfAdapter(async () => textResponse(OK, "<html></html>")),
];

export const REJECTION: FailureCase = ["a rejection", () => errorOfReply(BAD_REQUEST)];

export const CONFIGURATION_REFUSALS: FailureCase[] = [
  ["a 401", () => errorOfReply(UNAUTHORIZED)],
  ["a 403", () => errorOfReply(FORBIDDEN)],
];

export const failReads = ({ payment }: Pick<PurchaseStand, "payment">, error: AppError): void => {
  payment.hooks.beforeFetch = async () => {
    throw error;
  };
};

export const failStatements = (
  { payment }: Pick<PurchaseStand, "payment">,
  error: AppError,
): void => {
  payment.hooks.onList = async () => {
    throw error;
  };
};

export const failCharges = ({ payment }: Pick<PurchaseStand, "payment">, error: AppError): void => {
  payment.hooks.beforeCharge = async () => {
    throw error;
  };
};

export const errorEventsOf = ({ lines }: BillingObservers): string[] =>
  lines.filter(({ level }) => level === "error").map(({ message }) => message);

export const createNeighbour = async (
  ids: BillingFixtureIds,
  stand: PurchaseStand,
  options: RenewingOptions = {},
): Promise<PurchaseStand> => {
  const neighbour = {
    ...stand,
    buyer: await createTrackedBuyer(ids),
    onSale: await createProductOnSale(ids),
  };

  await createRenewingSubscription(neighbour, options);

  return neighbour;
};

type UnansweredCharge = {
  ageMs: number;
  form?: "due" | "in-grace";
  isRefStored?: boolean;
};

const createChargedRow = async (
  ids: BillingFixtureIds,
  { ageMs, form = "due" }: UnansweredCharge,
): Promise<PurchaseStand> => {
  const { stand } = await createSubscriber(ids, { form });

  await cleanupRaw.subscription.updateMany({
    where: { userId: stand.buyer.id },
    data: { nextChargeAt: new Date(stand.clock.now().getTime() + REPEAT_MS) },
  });
  stand.clock.advance(ageMs);

  return stand;
};

export const createUntakenCharge = async (ids: BillingFixtureIds, charge: UnansweredCharge) => {
  const stand = await createChargedRow(ids, charge);

  return { stand, purchase: await createRenewalRecord(stand, { ageMs: charge.ageMs }) };
};

export const createUnansweredCharge = async (ids: BillingFixtureIds, charge: UnansweredCharge) => {
  const stand = await createChargedRow(ids, charge);
  const { ageMs, isRefStored = true } = charge;

  return { stand, ...(await createInvoicedRenewal(stand, { ageMs, isRefStored })) };
};

export const createDueCrowd = async (
  ids: BillingFixtureIds,
  { onSale }: PurchaseStand,
  endsAt: Date[],
  amountCents: number,
): Promise<string[]> => {
  const crowd = endsAt.map((periodEnd) => ({ id: crypto.randomUUID(), periodEnd }));
  const { product, price } = onSale;
  const { currency, periodCount, periodUnit } = price;
  const soldAt = new Date(PURCHASE_NOW.getTime() - FOUR_WEEKS_MS);

  ids.buyerIds.push(...crowd.map(({ id }) => id));
  await cleanupRaw.user.createMany({
    data: crowd.map(({ id }) => ({
      id,
      email: `test-${id}@test.local`,
      name: "Test Crowd",
      password: PASSWORD_HASH,
    })),
  });
  await cleanupRaw.subscription.createMany({
    data: crowd.map(({ id: userId, periodEnd }) => ({
      userId,
      productId: product.id,
      priceId: price.id,
      provider: "MONOBANK",
      status: "ACTIVE",
      autoRenew: true,
      cardToken: encryptCardToken(CARD_TOKEN, userId),
      currentPeriodStart: soldAt,
      currentPeriodEnd: periodEnd,
    })),
  });
  await cleanupRaw.purchase.createMany({
    data: crowd.map(({ id: userId }) => ({
      userId,
      productId: product.id,
      priceId: price.id,
      kind: "NEW",
      stage: "PAID",
      autoRenew: true,
      amountCents,
      currency,
      periodCount,
      periodUnit,
      expiresAt: soldAt,
      deliveredAt: soldAt,
    })),
  });

  return crowd.map(({ id }) => id);
};
