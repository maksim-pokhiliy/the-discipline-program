import type {
  CreatePurchaseInput,
  PaymentPort,
  PurchaseState,
  PurchaseStatus,
} from "../infrastructure/payment/port";

const PAGE_ORIGIN = "https://pay.monobank.test";
const INVOICE_INSTANT = new Date("2027-01-01T00:00:00.000Z");
const REMOVABLE_STATUSES: ReadonlySet<PurchaseStatus> = new Set(["AWAITING_PAYMENT", "FAILED"]);

export type LedgerInvoice = {
  providerRef: string;
  pageUrl: string;
  input: CreatePurchaseInput;
  status: PurchaseStatus;
};

type PortCall = {
  method: "createPurchase" | "fetchPurchase" | "removePurchase";
  subject: string;
};

type FakePaymentHooks = {
  beforeCreate?: ((input: CreatePurchaseInput, index: number) => Promise<void>) | undefined;
  beforeFetch?: ((invoice: LedgerInvoice, index: number) => Promise<void>) | undefined;
  onRemove?: ((invoice: LedgerInvoice) => Promise<void>) | undefined;
};

export type FakePayment = {
  port: PaymentPort;
  calls: PortCall[];
  invoices: LedgerInvoice[];
  hooks: FakePaymentHooks;
  countCalls: (method: PortCall["method"]) => number;
  invoiceAt: (pageUrl: string | null) => LedgerInvoice;
  invoiceFor: (reference: string) => LedgerInvoice;
};

const outsideThisStep = (method: string): never => {
  throw new Error(`a purchase must not call ${method}`);
};

const stateOf = ({ providerRef, input, status }: LedgerInvoice): PurchaseState => ({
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
});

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

export const createFakePayment = (): FakePayment => {
  const calls: PortCall[] = [];
  const invoices: LedgerInvoice[] = [];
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

  const port: PaymentPort = {
    createPurchase: async (input) => {
      const index = record("createPurchase", input.reference);

      await hooks.beforeCreate?.(input, index);

      const providerRef = `test-invoice-${crypto.randomUUID()}`;
      const pageUrl = `${PAGE_ORIGIN}/${providerRef}`;

      invoices.push({ providerRef, pageUrl, input, status: "AWAITING_PAYMENT" });

      return { providerRef, redirectUrl: pageUrl };
    },
    fetchPurchase: async (providerRef) => {
      const index = record("fetchPurchase", providerRef);
      const invoice = byProviderRef(providerRef);

      await hooks.beforeFetch?.(invoice, index);

      return stateOf(invoice);
    },
    removePurchase: async (providerRef) => {
      record("removePurchase", providerRef);
      await (hooks.onRemove ?? expireWhenUnpaid)(byProviderRef(providerRef));
    },
    chargeStoredCard: async () => outsideThisStep("chargeStoredCard"),
    forgetStoredCard: async () => outsideThisStep("forgetStoredCard"),
    verifyWebhook: async () => outsideThisStep("verifyWebhook"),
    parseWebhook: () => outsideThisStep("parseWebhook"),
  };

  return {
    port,
    calls,
    invoices,
    hooks,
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
