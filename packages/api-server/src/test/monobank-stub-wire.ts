import { z } from "zod";

import type { Currency } from "@repo/contracts/common";

import { CURRENCY_CODES } from "../infrastructure/payment/__fixtures__/monobank-fixtures";
import type { CreatePurchaseInput, PurchaseState } from "../infrastructure/payment/port";

import { toWireBody } from "./fake-payment-wire";
import { htmlReply, jsonReply, type StubReply, type StubRequest } from "./local-ports";

const MS_PER_SECOND = 1_000;
const SEE_OTHER = 303;
const ERROR_STATUS_FLOOR = 400;
const ERROR_STATUS_CEILING = 599;
const ERROR_CODE = "STUB";
const LISTED_STATUSES = new Set(["PROCESSING", "HELD", "SUCCEEDED", "FAILED"]);
const PAYABLE_STATUSES = new Set(["AWAITING_PAYMENT", "PROCESSING"]);

const nextChargeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("PAID") }),
  z.object({ kind: z.literal("DECLINED"), failureCode: z.string() }),
  z.object({ kind: z.literal("CHALLENGE") }),
  z.object({
    kind: z.literal("HTTP_STATUS"),
    status: z.number().int().min(ERROR_STATUS_FLOOR).max(ERROR_STATUS_CEILING),
  }),
  z.object({ kind: z.literal("NO_ANSWER") }),
  z.object({ kind: z.literal("PAID_MESSAGE_LOST") }),
]);

export type NextCharge = z.infer<typeof nextChargeSchema>;

const nextPageSchema = z.object({
  kind: z.enum(["PAID", "PAID_MESSAGE_LOST", "HELD", "WRONG_AMOUNT"]),
});

export type NextPage = z.infer<typeof nextPageSchema>;

const currencySchema = z.number().transform((ccy, context): Currency => {
  const found = CURRENCY_CODES.find(([, code]) => code === ccy);

  if (found === undefined) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "unknown currency" });

    return z.NEVER;
  }

  return found[0];
});

const paymentRequestSchema = z.object({
  amount: z.number().int().positive(),
  ccy: currencySchema,
  merchantPaymInfo: z.object({
    reference: z.string().min(1),
    destination: z.string(),
    basketOrder: z.tuple([z.object({ name: z.string(), code: z.string() })]),
  }),
  redirectUrl: z.string().url().optional(),
  webHookUrl: z.string().url(),
  saveCardData: z.object({ walletId: z.string().min(1) }).optional(),
});

const chargeInitiationSchema = z.discriminatedUnion("initiationKind", [
  z.object({ initiationKind: z.literal("client"), redirectUrl: z.string().url() }),
  z.object({ initiationKind: z.literal("merchant"), redirectUrl: z.undefined() }),
]);

const removeRequestSchema = z.object({ invoiceId: z.string() });

const refundRequestSchema = z.object({ reference: z.string() });

const pageOutcomeSchema = z.enum(["paid", "declined"]);

export type PageOutcome = z.infer<typeof pageOutcomeSchema>;

const periodSchema = z.object({
  from: z.coerce.number().int(),
  to: z.coerce.number().int().optional(),
});

export const refusal = (status: number, errText: string): StubReply =>
  jsonReply({ errCode: ERROR_CODE, errText }, status);

export const redirectReply = (location: string): StubReply => ({
  status: SEE_OTHER,
  headers: { location },
  body: "",
});

export const readNextCharge = (body: string): NextCharge =>
  nextChargeSchema.parse(JSON.parse(body));

export const readNextPage = (body: string): NextPage => nextPageSchema.parse(JSON.parse(body));

export const readRefundedReference = (body: string): string =>
  refundRequestSchema.parse(JSON.parse(body)).reference;

const toPaymentInput = (body: unknown): CreatePurchaseInput => {
  const request = paymentRequestSchema.parse(body);
  const { reference, destination, basketOrder } = request.merchantPaymInfo;

  return {
    amountCents: request.amount,
    currency: request.ccy,
    reference,
    description: destination,
    basketLine: basketOrder[0],
    redirectUrl: request.redirectUrl ?? "",
    webhookUrl: request.webHookUrl,
    storeCard: request.saveCardData ?? null,
  };
};

export const readInvoiceInput = (body: string): CreatePurchaseInput =>
  toPaymentInput(JSON.parse(body));

export const readChargeInput = (body: string): CreatePurchaseInput => {
  const request: unknown = JSON.parse(body);

  chargeInitiationSchema.parse(request);

  return toPaymentInput(request);
};

export const readRemovedInvoiceId = (body: string): string =>
  removeRequestSchema.parse(JSON.parse(body)).invoiceId;

export const readPageOutcome = ({ url }: StubRequest): PageOutcome =>
  pageOutcomeSchema.parse(url.searchParams.get("outcome"));

export const isPayable = ({ status }: Pick<PurchaseState, "status">): boolean =>
  PAYABLE_STATUSES.has(status);

export const statementReply = (states: PurchaseState[], { url }: StubRequest): StubReply => {
  const { from, to } = periodSchema.parse(Object.fromEntries(url.searchParams));
  const end = to === undefined ? Date.now() : to * MS_PER_SECOND;
  const listed = states.filter(
    ({ status, createdAt }) =>
      LISTED_STATUSES.has(status) &&
      createdAt.getTime() >= from * MS_PER_SECOND &&
      createdAt.getTime() <= end,
  );

  return jsonReply({
    list: listed
      .map((state) => ({ ...toWireBody(state), date: state.createdAt.toISOString() }))
      .reverse(),
  });
};

const buttonOf = (pageUrl: string, outcome: PageOutcome, label: string): string =>
  `<form method="post" action="${pageUrl}&amp;outcome=${outcome}"><button>${label}</button></form>`;

export const pageReply = (state: PurchaseState, pageUrl: string): StubReply => {
  const buttons = isPayable(state)
    ? [buttonOf(pageUrl, "paid", "Pay"), buttonOf(pageUrl, "declined", "Decline")]
    : [];

  return htmlReply(
    [
      "<!doctype html><title>Local Monobank</title><h1>Local Monobank</h1>",
      `<p>Invoice ${state.providerRef}: ${state.status}</p>`,
      `<p>${state.amountCents / 100} ${state.currency}</p>`,
      ...buttons,
    ].join("\n"),
  );
};
