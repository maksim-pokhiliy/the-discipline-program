import { type BillingWebhookEvent, type Prisma } from "@prisma/client";

import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import type { PurchaseState, PurchaseStatus } from "../../infrastructure/payment";
import { handlePrismaError, toInputJson, withMappedErrors } from "../../utils";

const PROVIDER = "MONOBANK";
const CARD_TOKEN_KEY = "cardToken";
const CARD_TOKEN_MARKER = "[REDACTED]";
const NO_CARD = "NO_CARD";
const MONEY_EVENT_KEY =
  /^(?<providerRef>.+):(?<status>SUCCEEDED|REFUNDED):(?<toldAt>[\dT:.-]+Z):(?<returnedCents>\d+):[A-Z_]+$/;

export type RecordWebhookEventInput = {
  rawBody: string;
  state: PurchaseState;
  now: Date;
};

export type RecordedWebhookEvent = {
  id: string;
  purchaseId: string | null;
  isRenewal: boolean;
  isProcessed: boolean;
};

export type UnfinishedMessage = {
  purchaseId: string;
  providerRef: string;
  toldStatus: PurchaseStatus;
  toldReturnedCents: number;
};

type MoneyMessage = {
  providerRef: string;
  toldStatus: "SUCCEEDED" | "REFUNDED";
  toldAt: Date;
  toldReturnedCents: number;
};

const toEventKey = ({
  providerRef,
  status,
  modifiedAt,
  returnedCents,
  storedCard,
}: PurchaseState): string =>
  [
    providerRef,
    status,
    modifiedAt.toISOString(),
    returnedCents ?? 0,
    storedCard?.status ?? NO_CARD,
  ].join(":");

const readMoneyMessage = (eventKey: string): MoneyMessage | null => {
  const { providerRef, status, toldAt, returnedCents } =
    MONEY_EVENT_KEY.exec(eventKey)?.groups ?? {};

  if (providerRef === undefined || toldAt === undefined) {
    return null;
  }

  return {
    providerRef,
    toldStatus: status === "REFUNDED" ? "REFUNDED" : "SUCCEEDED",
    toldAt: new Date(toldAt),
    toldReturnedCents: Number(returnedCents),
  };
};

const toCleanPayload = (rawBody: string): Prisma.InputJsonValue =>
  toInputJson(
    JSON.parse(rawBody, (key: string, value: unknown) =>
      key === CARD_TOKEN_KEY ? CARD_TOKEN_MARKER : value,
    ),
  );

const findRecord = async (
  reference: string | null,
): Promise<Pick<BillingWebhookEvent, "purchaseId" | "orderId">> => {
  if (reference === null) {
    return { purchaseId: null, orderId: null };
  }

  const purchase = await prisma.purchase.findUnique({
    where: { id: reference },
    select: { id: true },
  });

  if (purchase !== null) {
    return { purchaseId: purchase.id, orderId: null };
  }

  const order = await prisma.purchaseOrder.findUnique({
    where: { id: reference },
    select: { id: true },
  });

  return { purchaseId: null, orderId: order?.id ?? null };
};

const isAbout = (id: string): Prisma.BillingWebhookEventWhereInput => ({
  OR: [{ purchaseId: id }, { orderId: id }],
});

export const recordWebhookEvent = async ({
  rawBody,
  state,
  now,
}: RecordWebhookEventInput): Promise<RecordedWebhookEvent> => {
  const eventKey = toEventKey(state);

  try {
    const { count } = await prisma.billingWebhookEvent.createMany({
      data: {
        provider: PROVIDER,
        eventKey,
        payload: toCleanPayload(rawBody),
        ...(await findRecord(state.reference)),
        receivedAt: now,
      },
      skipDuplicates: true,
    });
    const { id, orderId, purchase, processedAt, ...event } =
      await prisma.billingWebhookEvent.findUniqueOrThrow({
        where: { provider_eventKey: { provider: PROVIDER, eventKey } },
        select: {
          id: true,
          purchaseId: true,
          orderId: true,
          purchase: { select: { kind: true } },
          processedAt: true,
        },
      });

    const purchaseId = event.purchaseId ?? orderId;

    if (count > 0) {
      logger.info("billing.webhook.recorded", { eventId: id, purchaseId, status: state.status });
    }

    return {
      id,
      purchaseId,
      isRenewal: purchase?.kind === "RENEWAL",
      isProcessed: processedAt !== null,
    };
  } catch (error) {
    return handlePrismaError(error, { entity: "Billing event" });
  }
};

const updateEvents = async (
  where: Prisma.BillingWebhookEventWhereInput,
  data: { processedAt?: Date; error: string | null },
): Promise<void> => {
  try {
    await prisma.billingWebhookEvent.updateMany({ where, data });
  } catch (error) {
    handlePrismaError(error, { entity: "Billing event" });
  }
};

type FinishedWith = "UNKNOWN_PURCHASE" | "INVOICE_MISMATCH" | null;

export const finishWebhookEvent = (
  eventId: string,
  now: Date,
  error: FinishedWith,
): Promise<void> => updateEvents({ id: eventId }, { processedAt: now, error });

export const failWebhookEvent = (eventId: string, error: string): Promise<void> =>
  updateEvents({ id: eventId, processedAt: null }, { error });

export const finishEventsOfPurchase = (
  purchaseId: string,
  receivedBefore: Date,
  now: Date,
  error: FinishedWith = null,
): Promise<void> =>
  updateEvents(
    { ...isAbout(purchaseId), processedAt: null, receivedAt: { lte: receivedBefore } },
    { processedAt: now, error },
  );

export const finishUnknownEvents = (receivedBefore: Date, now: Date): Promise<void> =>
  updateEvents(
    {
      provider: PROVIDER,
      purchaseId: null,
      orderId: null,
      processedAt: null,
      receivedAt: { lte: receivedBefore },
    },
    { processedAt: now, error: "UNKNOWN_PURCHASE" },
  );

export const passEventsToPurchases = async (): Promise<void> => {
  await withMappedErrors(
    prisma.$executeRaw`
      UPDATE app_billing_webhook_events AS event
      SET "purchaseId" = purchase_order."purchaseId"
      FROM app_purchase_orders AS purchase_order
      WHERE event."orderId" = purchase_order.id
        AND event."purchaseId" IS NULL
        AND event."processedAt" IS NULL
        AND purchase_order.stage = 'PAID'
        AND purchase_order."purchaseId" IS NOT NULL
    `,
    "Billing event",
  );
};

export const readToldPaymentInstant = async (
  tx: TxClient,
  purchaseId: string,
  providerRef: string,
): Promise<Date | null> => {
  const events = await tx.billingWebhookEvent.findMany({
    where: { provider: PROVIDER, ...isAbout(purchaseId) },
    select: { eventKey: true },
  });
  const instants = events.flatMap(({ eventKey }) => {
    const message = readMoneyMessage(eventKey);
    const isCleanSuccess =
      message?.providerRef === providerRef &&
      message.toldStatus === "SUCCEEDED" &&
      message.toldReturnedCents === 0;

    return isCleanSuccess ? [message.toldAt.getTime()] : [];
  });

  return instants.length === 0 ? null : new Date(Math.min(...instants));
};

const readUnfinishedWhere = async (
  where: Prisma.BillingWebhookEventWhereInput,
): Promise<UnfinishedMessage[]> => {
  const events = await withMappedErrors(
    prisma.billingWebhookEvent.findMany({
      where: { provider: PROVIDER, processedAt: null, ...where },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      select: { purchaseId: true, orderId: true, eventKey: true },
    }),
    "Billing event",
  );

  return events.flatMap(({ orderId, eventKey, ...event }) => {
    const purchaseId = event.purchaseId ?? orderId;
    const message = readMoneyMessage(eventKey);

    if (purchaseId === null || message === null) {
      return [];
    }

    const { providerRef, toldStatus, toldReturnedCents } = message;

    return [{ purchaseId, providerRef, toldStatus, toldReturnedCents }];
  });
};

export const readUnfinishedMessages = (userId: string): Promise<UnfinishedMessage[]> =>
  readUnfinishedWhere({ OR: [{ purchase: { userId } }, { order: { purchase: { userId } } }] });

export const readUnfinishedMessagesOfOrders = (): Promise<UnfinishedMessage[]> =>
  readUnfinishedWhere({
    purchaseId: null,
    order: { stage: { in: ["OPEN", "UNCONFIRMED"] } },
  });

export const readUnfinishedMessagesAbout = (purchaseId: string): Promise<UnfinishedMessage[]> =>
  readUnfinishedWhere(isAbout(purchaseId));
