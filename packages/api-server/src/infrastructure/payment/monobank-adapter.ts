import { createMonobankHttp, type MonobankHttp } from "./monobank-http";
import {
  checkOutgoing,
  readChargeOutcome,
  readCreatePurchaseResult,
  readPublicKeyValue,
  readPurchaseState,
  readStatement,
} from "./monobank-parse";
import { createWebhookVerifier, type WebhookVerifier } from "./monobank-signature";
import {
  BASKET_QUANTITY,
  BASKET_UNIT,
  CCY_BY_CURRENCY,
  INITIATION_KIND_CLIENT,
  INITIATION_KIND_MERCHANT,
  type InvoiceCreateRequest,
  invoiceCreateRequestSchema,
  invoiceRemoveRequestSchema,
  invoiceStatusQuerySchema,
  MONOBANK_PATH,
  PAYMENT_TYPE_DEBIT,
  statementQuerySchema,
  walletCardQuerySchema,
  type WalletPaymentRequest,
  walletPaymentRequestSchema,
} from "./monobank-wire";
import type {
  BasketLine,
  ChargeOutcome,
  ChargeStoredCardInput,
  CreatePurchaseInput,
  CreatePurchaseResult,
  PaymentPort,
  PurchaseState,
  StatementEntry,
} from "./port";

const MS_PER_SECOND = 1_000;

export type MonobankAdapterConfig = {
  apiUrl: string;
  merchantToken: string;
  webhookPublicKey?: string | undefined;
  fetch?: typeof fetch | undefined;
};

type StatementPeriod = Parameters<PaymentPort["listPayments"]>[0];

type MerchantPaymInfoSource = {
  amountCents: number;
  reference: string;
  description: string;
  basketLine: BasketLine;
};

const buildMerchantPaymInfo = (
  source: MerchantPaymInfoSource,
): InvoiceCreateRequest["merchantPaymInfo"] => ({
  reference: source.reference,
  destination: source.description,
  basketOrder: [
    {
      name: source.basketLine.name,
      qty: BASKET_QUANTITY,
      sum: source.amountCents,
      total: source.amountCents,
      unit: BASKET_UNIT,
      code: source.basketLine.code,
    },
  ],
});

const buildInvoiceRequest = (input: CreatePurchaseInput): InvoiceCreateRequest => ({
  amount: input.amountCents,
  ccy: CCY_BY_CURRENCY[input.currency],
  merchantPaymInfo: buildMerchantPaymInfo(input),
  redirectUrl: input.redirectUrl,
  webHookUrl: input.webhookUrl,
  paymentType: PAYMENT_TYPE_DEBIT,
  ...(input.validitySeconds !== undefined && { validity: input.validitySeconds }),
  ...(input.storeCard !== null && {
    saveCardData: { saveCard: true, walletId: input.storeCard.walletId },
  }),
});

const buildChargeRequest = (input: ChargeStoredCardInput): WalletPaymentRequest => {
  const request: WalletPaymentRequest = {
    cardToken: input.cardToken,
    amount: input.amountCents,
    ccy: CCY_BY_CURRENCY[input.currency],
    initiationKind: INITIATION_KIND_MERCHANT,
    merchantPaymInfo: buildMerchantPaymInfo(input),
    paymentType: PAYMENT_TYPE_DEBIT,
    webHookUrl: input.webhookUrl,
  };

  if (input.customerReturnUrl === undefined) {
    return request;
  }

  return {
    ...request,
    initiationKind: INITIATION_KIND_CLIENT,
    redirectUrl: input.customerReturnUrl,
  };
};

const buildStatementQuery = ({ from, to }: StatementPeriod): { from: string; to: string } => ({
  from: String(Math.floor(from.getTime() / MS_PER_SECOND)),
  to: String(Math.ceil(to.getTime() / MS_PER_SECOND)),
});

const createVerifier = (
  webhookPublicKey: string | undefined,
  http: MonobankHttp,
): WebhookVerifier =>
  createWebhookVerifier({
    pinnedKey: webhookPublicKey || undefined,
    fetchKey: async () =>
      readPublicKeyValue(await http.send({ method: "GET", path: MONOBANK_PATH.publicKey })),
  });

export const createMonobankAdapter = (config: MonobankAdapterConfig): PaymentPort => {
  const http = createMonobankHttp({
    apiUrl: config.apiUrl,
    merchantToken: config.merchantToken,
    fetch: config.fetch,
  });
  const verifier = createVerifier(config.webhookPublicKey, http);

  const createPurchase = async (input: CreatePurchaseInput): Promise<CreatePurchaseResult> => {
    const path = MONOBANK_PATH.invoiceCreate;
    const body = checkOutgoing(invoiceCreateRequestSchema, buildInvoiceRequest(input), path);

    return readCreatePurchaseResult(await http.send({ method: "POST", path, body }));
  };

  const chargeStoredCard = async (input: ChargeStoredCardInput): Promise<ChargeOutcome> => {
    const path = MONOBANK_PATH.walletPayment;
    const body = checkOutgoing(walletPaymentRequestSchema, buildChargeRequest(input), path);
    const secrets = [input.cardToken];

    return readChargeOutcome(await http.send({ method: "POST", path, body, secrets }));
  };

  const fetchPurchase = async (providerRef: string): Promise<PurchaseState> => {
    const path = MONOBANK_PATH.invoiceStatus;
    const query = checkOutgoing(invoiceStatusQuerySchema, { invoiceId: providerRef }, path);

    return readPurchaseState(await http.send({ method: "GET", path, query }));
  };

  const listPayments = async (period: StatementPeriod): Promise<StatementEntry[]> => {
    const path = MONOBANK_PATH.statement;
    const query = checkOutgoing(statementQuerySchema, buildStatementQuery(period), path);

    return readStatement(await http.send({ method: "GET", path, query }));
  };

  const removePurchase = async (providerRef: string): Promise<void> => {
    const path = MONOBANK_PATH.invoiceRemove;
    const body = checkOutgoing(invoiceRemoveRequestSchema, { invoiceId: providerRef }, path);

    await http.send({ method: "POST", path, body });
  };

  const forgetStoredCard = async (cardToken: string): Promise<void> => {
    const path = MONOBANK_PATH.walletCard;
    const query = checkOutgoing(walletCardQuerySchema, { cardToken }, path);
    const secrets = [cardToken];

    await http.send({ method: "DELETE", path, query, secrets });
  };

  return {
    createPurchase,
    chargeStoredCard,
    fetchPurchase,
    listPayments,
    removePurchase,
    forgetStoredCard,
    verifyWebhook: verifier.verify,
    parseWebhook: readPurchaseState,
  };
};
