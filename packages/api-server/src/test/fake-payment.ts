import { BadGatewayError } from "@repo/errors";

import type {
  ChargeOutcome,
  ChargeStoredCardInput,
  CreatePurchaseInput,
  PaymentPort,
  PurchaseState,
  PurchaseStatus,
  SignedWebhook,
  StatementEntry,
  StoredCard,
} from "../infrastructure/payment/port";

import {
  chargedInputOf,
  chargeOutcomeOf,
  type StatementPeriod,
  statementOf,
} from "./fake-payment-charge";
import { toWireBody } from "./fake-payment-wire";

const PAGE_ORIGIN = "https://pay.monobank.test";
const INVOICE_INSTANT = new Date("2027-01-01T00:00:00.000Z");
const REMOVABLE_STATUSES: ReadonlySet<PurchaseStatus> = new Set(["AWAITING_PAYMENT", "FAILED"]);

export type InvoiceFacts = Partial<Omit<PurchaseState, "status">>;

export type LedgerInvoice = {
  providerRef: string;
  pageUrl: string;
  input: CreatePurchaseInput;
  status: PurchaseStatus;
  facts?: InvoiceFacts | undefined;
};

type Message = {
  told?: Partial<PurchaseState> | undefined;
  extra?: Record<string, unknown> | undefined;
};

type PortCall = {
  method:
    | "createPurchase"
    | "chargeStoredCard"
    | "fetchPurchase"
    | "listPayments"
    | "removePurchase";
  subject: string;
};

type FakePaymentHooks = {
  beforeCreate?: ((input: CreatePurchaseInput, index: number) => Promise<void>) | undefined;
  beforeFetch?: ((invoice: LedgerInvoice, index: number) => Promise<void>) | undefined;
  onRemove?: ((invoice: LedgerInvoice) => Promise<void>) | undefined;
  beforeCharge?: ((input: ChargeStoredCardInput, index: number) => Promise<void>) | undefined;
  onCharge?:
    | ((
        invoice: LedgerInvoice,
        index: number,
      ) => Promise<Pick<ChargeOutcome, "challengeUrl"> | void>)
    | undefined;
  onList?: ((period: StatementPeriod, index: number) => Promise<StatementEntry[]>) | undefined;
};

export type FakePayment = {
  port: PaymentPort;
  calls: PortCall[];
  invoices: LedgerInvoice[];
  hooks: FakePaymentHooks;
  addInvoice: (input: CreatePurchaseInput, status?: PurchaseStatus) => LedgerInvoice;
  sign: (rawBody: string) => SignedWebhook;
  tell: (invoice: LedgerInvoice, message?: Message) => SignedWebhook;
  countCalls: (method: PortCall["method"]) => number;
  invoiceAt: (pageUrl: string | null) => LedgerInvoice;
  invoiceFor: (reference: string) => LedgerInvoice;
};

const outsideThisStep = (method: string): never => {
  throw new Error(`a purchase must not call ${method}`);
};

export const invoiceStateOf = ({
  providerRef,
  input,
  status,
  facts,
}: LedgerInvoice): PurchaseState => ({
  providerRef,
  status,
  amountCents: input.amountCents,
  currency: input.currency,
  reference: input.reference,
  createdAt: INVOICE_INSTANT,
  modifiedAt: INVOICE_INSTANT,
  storedCard: null,
  paidWith: null,
  returnedCents: null,
  failureCode: null,
  ...facts,
});

export const payInvoice = (
  invoice: LedgerInvoice,
  paidAt: Date,
  storedCard: StoredCard | null = null,
): void => {
  invoice.status = "SUCCEEDED";
  invoice.facts = { ...invoice.facts, modifiedAt: paidAt, storedCard, returnedCents: 0 };
};

export const failInvoice = (
  invoice: LedgerInvoice,
  failedAt: Date,
  failureCode: string | null = null,
): void => {
  invoice.status = "FAILED";
  invoice.facts = { ...invoice.facts, modifiedAt: failedAt, failureCode };
};

export const refundInvoice = (
  invoice: LedgerInvoice,
  refundedAt: Date,
  returnedCents = invoice.input.amountCents,
): void => {
  invoice.status = returnedCents === invoice.input.amountCents ? "REFUNDED" : "SUCCEEDED";
  invoice.facts = { ...invoice.facts, modifiedAt: refundedAt, returnedCents };
};

const expireWhenUnpaid = async (invoice: LedgerInvoice): Promise<void> => {
  if (REMOVABLE_STATUSES.has(invoice.status)) {
    invoice.status = "EXPIRED";
  }
};

const findInvoice = (
  invoices: LedgerInvoice[],
  what: string,
  isWanted: (invoice: LedgerInvoice) => boolean,
): LedgerInvoice => {
  const invoice = invoices.find(isWanted);

  if (invoice === undefined) {
    throw new Error(`the fake holds no invoice with ${what}`);
  }

  return invoice;
};

export const createFakePayment = (now: () => Date = () => INVOICE_INSTANT): FakePayment => {
  const calls: PortCall[] = [];
  const invoices: LedgerInvoice[] = [];
  const signedBodies = new Map<string, string>();
  const toldStates = new Map<string, PurchaseState>();
  const hooks: FakePaymentHooks = {};

  const countCalls = (method: PortCall["method"]): number =>
    calls.filter((call) => call.method === method).length;

  const record = (method: PortCall["method"], subject: string): number => {
    const index = countCalls(method);

    calls.push({ method, subject });

    return index;
  };

  const byProviderRef = (providerRef: string): LedgerInvoice =>
    findInvoice(
      invoices,
      `the id ${providerRef}`,
      (invoice) => invoice.providerRef === providerRef,
    );

  const addInvoice = (
    input: CreatePurchaseInput,
    status: PurchaseStatus = "AWAITING_PAYMENT",
  ): LedgerInvoice => {
    const providerRef = `test-invoice-${crypto.randomUUID()}`;
    const openedAt = now();
    const invoice: LedgerInvoice = {
      providerRef,
      pageUrl: `${PAGE_ORIGIN}/${providerRef}`,
      input,
      status,
      facts: { createdAt: openedAt, modifiedAt: openedAt },
    };

    invoices.push(invoice);

    return invoice;
  };

  const sign = (rawBody: string): SignedWebhook => {
    const signature = `test-signature-${crypto.randomUUID()}`;

    signedBodies.set(signature, rawBody);

    return { rawBody, signature };
  };

  const tell = (invoice: LedgerInvoice, { told, extra }: Message = {}): SignedWebhook => {
    const state = { ...invoiceStateOf(invoice), ...told };
    const message = sign(JSON.stringify({ ...toWireBody(state), ...extra }));

    toldStates.set(message.rawBody, state);

    return message;
  };

  const readTold = (rawBody: string): PurchaseState => {
    const state = toldStates.get(rawBody);

    if (state === undefined) {
      throw new BadGatewayError("monobank sent an invoice we cannot read");
    }

    return state;
  };

  const port: PaymentPort = {
    createPurchase: async (input) => {
      const index = record("createPurchase", input.reference);

      await hooks.beforeCreate?.(input, index);

      const { providerRef, pageUrl } = addInvoice(input);

      return { providerRef, redirectUrl: pageUrl };
    },
    fetchPurchase: async (providerRef) => {
      const index = record("fetchPurchase", providerRef);
      const invoice = byProviderRef(providerRef);

      await hooks.beforeFetch?.(invoice, index);

      return invoiceStateOf(invoice);
    },
    removePurchase: async (providerRef) => {
      record("removePurchase", providerRef);
      await (hooks.onRemove ?? expireWhenUnpaid)(byProviderRef(providerRef));
    },
    chargeStoredCard: async (input) => {
      const index = record("chargeStoredCard", input.reference);

      await hooks.beforeCharge?.(input, index);

      if (hooks.onCharge === undefined) {
        return outsideThisStep("chargeStoredCard");
      }

      const invoice = addInvoice(chargedInputOf(input), "PROCESSING");
      const reply = await hooks.onCharge(invoice, index);

      return chargeOutcomeOf(invoiceStateOf(invoice), reply?.challengeUrl);
    },
    listPayments: async (period) => {
      const index = record(
        "listPayments",
        `${period.from.toISOString()}/${period.to.toISOString()}`,
      );

      return hooks.onList?.(period, index) ?? statementOf(invoices.map(invoiceStateOf), period);
    },
    forgetStoredCard: async () => outsideThisStep("forgetStoredCard"),
    verifyWebhook: async ({ rawBody, signature }) => signedBodies.get(signature) === rawBody,
    parseWebhook: readTold,
  };

  return {
    port,
    calls,
    invoices,
    hooks,
    addInvoice,
    sign,
    tell,
    countCalls,
    invoiceAt: (pageUrl) =>
      findInvoice(invoices, `the page ${pageUrl}`, (invoice) => invoice.pageUrl === pageUrl),
    invoiceFor: (reference) =>
      findInvoice(
        invoices,
        `the reference ${reference}`,
        (invoice) => invoice.input.reference === reference,
      ),
  };
};

export const payablePagesHandedOut = (
  payment: FakePayment,
  answers: { pageUrl: string | null }[],
): string[] =>
  [...new Set(answers.flatMap(({ pageUrl }) => pageUrl ?? []))].filter(
    (pageUrl) => payment.invoiceAt(pageUrl).status === "AWAITING_PAYMENT",
  );
