import type { KeyObject } from "node:crypto";

import { logger } from "@repo/shared";

import {
  generateSigningKey,
  INVOICE_CREATE_PATH,
  INVOICE_REMOVE_PATH,
  INVOICE_STATUS_PATH,
  PUBLIC_KEY_PATH,
  publicKeyValueOf,
  signBody,
  WALLET_PAYMENT_PATH,
} from "../infrastructure/payment/__fixtures__/monobank-fixtures";

import {
  createFakePayment,
  failInvoice,
  type FakePayment,
  invoiceStateOf,
  type LedgerInvoice,
  payInvoice,
  refundInvoice,
} from "./fake-payment";
import { toWireBody } from "./fake-payment-wire";
import { jsonReply, type StubReply, type StubRequest } from "./local-ports";
import {
  isPayable,
  type NextCharge,
  type NextPage,
  pageReply,
  readChargeInput,
  readInvoiceInput,
  readNextCharge,
  readNextPage,
  readPageOutcome,
  readRefundedReference,
  readRemovedInvoiceId,
  redirectReply,
  refusal,
  statementReply,
} from "./monobank-stub-wire";

export type StubBank = {
  chooseNextCharge: (outcome: NextCharge) => void;
  replyTo: (request: StubRequest) => Promise<StubReply | null>;
};

type BankState = {
  ledger: FakePayment;
  privateKey: KeyObject;
  publicKey: KeyObject;
  nextCharge: NextCharge;
  nextPage: NextPage;
};

type Handler = (
  bank: BankState,
  request: StubRequest,
) => StubReply | null | Promise<StubReply | null>;

const STATEMENT_PATH = "/api/merchant/statement";
const PAGE_PATH = "/pay";
const NEXT_CHARGE_PATH = "/stub/next-charge";
const NEXT_PAGE_PATH = "/stub/next-page";
const REFUND_PATH = "/stub/refund";
const DEFAULT_CHARGE: NextCharge = { kind: "PAID" };
const DEFAULT_PAGE: NextPage = { kind: "PAID" };
const WRONG_AMOUNT_EXCESS_CENTS = 100;
const PAGE_DECLINE_CODE = "59";
const STUB_CARD = { maskedPan: "424242******4242", paymentSystem: "visa" };
const BAD_REQUEST = 400;
const NOT_FOUND = 404;

const wireBodyOf = (invoice: LedgerInvoice): Record<string, unknown> =>
  toWireBody(invoiceStateOf(invoice));

const pageUrlOf = ({ url }: StubRequest, { providerRef }: LedgerInvoice): string =>
  `${url.origin}${PAGE_PATH}?invoiceId=${providerRef}`;

const sendMessage = async (
  { privateKey }: BankState,
  { providerRef, status, input }: LedgerInvoice,
  rawBody: string,
): Promise<void> => {
  try {
    const { status: answer, ok: isTaken } = await fetch(input.webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "x-sign": signBody(privateKey, rawBody) },
      body: rawBody,
    });

    if (!isTaken) {
      logger.warn("monobank_stub.message_refused", { providerRef, status, answer });
    }
  } catch {
    logger.warn("monobank_stub.message_not_delivered", { providerRef, status });
  }
};

const tell = (bank: BankState, invoice: LedgerInvoice): void => {
  void sendMessage(bank, invoice, JSON.stringify(wireBodyOf(invoice)));
};

const replyAbout = (
  invoice: LedgerInvoice | undefined,
  toReply: (invoice: LedgerInvoice) => StubReply | Promise<StubReply>,
): StubReply | Promise<StubReply> =>
  invoice === undefined ? refusal(NOT_FOUND, "invoice not found") : toReply(invoice);

const withInvoice = (
  { ledger }: BankState,
  invoiceId: string | null,
  toReply: (invoice: LedgerInvoice) => StubReply | Promise<StubReply>,
): StubReply | Promise<StubReply> =>
  replyAbout(
    ledger.invoices.find(({ providerRef }) => providerRef === invoiceId),
    toReply,
  );

const createInvoice: Handler = (bank, request) => {
  const invoice = bank.ledger.addInvoice(readInvoiceInput(request.body));

  return jsonReply({ invoiceId: invoice.providerRef, pageUrl: pageUrlOf(request, invoice) });
};

const readInvoice: Handler = (bank, { url }) =>
  withInvoice(bank, url.searchParams.get("invoiceId"), (invoice) => jsonReply(wireBodyOf(invoice)));

const removeInvoice: Handler = (bank, { body }) =>
  withInvoice(bank, readRemovedInvoiceId(body), async ({ providerRef }) => {
    await bank.ledger.port.removePurchase(providerRef);

    return jsonReply({});
  });

const chargeCard: Handler = (bank, request) => {
  const input = readChargeInput(request.body);
  const outcome = bank.nextCharge;

  bank.nextCharge = DEFAULT_CHARGE;

  if (outcome.kind === "HTTP_STATUS") {
    return refusal(outcome.status, "the outcome chosen for this charge");
  }

  const invoice = bank.ledger.addInvoice(input, "PROCESSING");

  if (outcome.kind === "CHALLENGE") {
    return jsonReply({ ...wireBodyOf(invoice), tdsUrl: pageUrlOf(request, invoice) });
  }

  if (outcome.kind === "DECLINED") {
    failInvoice(invoice, new Date(), outcome.failureCode);
  } else {
    payInvoice(invoice, new Date());
  }

  if (outcome.kind === "NO_ANSWER") {
    return null;
  }

  if (outcome.kind !== "PAID_MESSAGE_LOST") {
    tell(bank, invoice);
  }

  return jsonReply(wireBodyOf(invoice));
};

const listPayments: Handler = ({ ledger }, request) =>
  statementReply(ledger.invoices.map(invoiceStateOf), request);

const showPage: Handler = (bank, request) =>
  withInvoice(bank, request.url.searchParams.get("invoiceId"), (invoice) =>
    pageReply(invoiceStateOf(invoice), pageUrlOf(request, invoice)),
  );

const payOnPage = (invoice: LedgerInvoice): void => {
  const { storeCard } = invoice.input;

  payInvoice(
    invoice,
    new Date(),
    storeCard && {
      ...STUB_CARD,
      status: "STORED",
      walletId: storeCard.walletId,
      cardToken: `stub-card-${crypto.randomUUID()}`,
    },
  );
};

const settlePaidPage = (bank: BankState, invoice: LedgerInvoice): void => {
  const { kind } = bank.nextPage;

  bank.nextPage = DEFAULT_PAGE;

  if (kind === "WRONG_AMOUNT") {
    const amountCents = invoice.input.amountCents + WRONG_AMOUNT_EXCESS_CENTS;

    invoice.input = { ...invoice.input, amountCents };
  }

  if (kind === "HELD") {
    invoice.status = "HELD";
    invoice.facts = { ...invoice.facts, modifiedAt: new Date() };
  } else {
    payOnPage(invoice);
  }

  if (kind !== "PAID_MESSAGE_LOST") {
    tell(bank, invoice);
  }
};

const settlePage: Handler = (bank, request) =>
  withInvoice(bank, request.url.searchParams.get("invoiceId"), (invoice) => {
    const outcome = readPageOutcome(request);

    if (isPayable(invoice)) {
      if (outcome === "paid") {
        settlePaidPage(bank, invoice);
      } else {
        failInvoice(invoice, new Date(), PAGE_DECLINE_CODE);
        tell(bank, invoice);
      }
    }

    return redirectReply(invoice.input.redirectUrl || pageUrlOf(request, invoice));
  });

const refundPayment: Handler = (bank, { body }) => {
  const reference = readRefundedReference(body);

  return replyAbout(
    bank.ledger.invoices.find(({ input }) => input.reference === reference),
    (invoice) => {
      if (invoice.status !== "SUCCEEDED") {
        return refusal(BAD_REQUEST, "invoice is not paid");
      }

      refundInvoice(invoice, new Date());
      tell(bank, invoice);

      return jsonReply(wireBodyOf(invoice));
    },
  );
};

const HANDLERS: Record<string, Handler> = {
  [`POST ${INVOICE_CREATE_PATH}`]: createInvoice,
  [`GET ${INVOICE_STATUS_PATH}`]: readInvoice,
  [`POST ${INVOICE_REMOVE_PATH}`]: removeInvoice,
  [`POST ${WALLET_PAYMENT_PATH}`]: chargeCard,
  [`GET ${STATEMENT_PATH}`]: listPayments,
  [`GET ${PUBLIC_KEY_PATH}`]: ({ publicKey }) => jsonReply({ key: publicKeyValueOf(publicKey) }),
  [`GET ${PAGE_PATH}`]: showPage,
  [`POST ${PAGE_PATH}`]: settlePage,
  [`POST ${NEXT_CHARGE_PATH}`]: (bank, { body }) => {
    bank.nextCharge = readNextCharge(body);

    return jsonReply(bank.nextCharge);
  },
  [`POST ${NEXT_PAGE_PATH}`]: (bank, { body }) => {
    bank.nextPage = readNextPage(body);

    return jsonReply(bank.nextPage);
  },
  [`POST ${REFUND_PATH}`]: refundPayment,
};

export const createStubBank = (): StubBank => {
  const bank: BankState = {
    ledger: createFakePayment(() => new Date()),
    ...generateSigningKey(),
    nextCharge: DEFAULT_CHARGE,
    nextPage: DEFAULT_PAGE,
  };

  return {
    chooseNextCharge: (outcome) => {
      bank.nextCharge = outcome;
    },
    replyTo: async (request) => {
      const handler = HANDLERS[`${request.method} ${request.url.pathname}`];

      if (handler === undefined) {
        return refusal(NOT_FOUND, "the local Monobank has no such address");
      }

      try {
        return await handler(bank, request);
      } catch (error) {
        return refusal(BAD_REQUEST, error instanceof Error ? error.message : String(error));
      }
    },
  };
};
