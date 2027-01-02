import { type Prisma, type Purchase, type PurchaseOrder, type User } from "@prisma/client";

import {
  startOrderRequestSchema,
  type StartOrderRequest,
  type StartOrderResponse,
} from "@repo/contracts/billing/purchase";
import { Currency } from "@repo/contracts/common";

import type { StoredCard } from "../infrastructure/payment/port";

import { createBarrier, type HeldTransaction } from "./concurrency";
import { type FakeEmail } from "./fake-email";
import { type LedgerInvoice, payInvoice } from "./fake-payment";
import { cleanupRaw } from "./helpers";
import { listLockWaiters, untilWaitsOrEnds } from "./lock-waiters";
import { newEmail, type OrderStand, readAccount, readOrder } from "./order-fixtures";
import { sendList } from "./owed-email-fixtures";
import { createInvoicedPurchase, type InvoicedPurchase, storedCardOf } from "./payment-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "./purchase-stand";

export const BUYER_NAME = "Olena Newcomer";
export const SITE_URL = "http://localhost:3001";
export const PLATFORM_URL = "http://localhost:3002";
export const LINK_IN_LETTER = /http:\/\/localhost:3002\/invite\/([\w-]+)/;

export type OpenedOrder = {
  answer: Extract<StartOrderResponse, { outcome: "PAGE" }>;
  invoice: LedgerInvoice;
  order: PurchaseOrder;
  secret: string;
  email: string;
};

export const requestOf = (
  { onSale }: Pick<PurchaseStand, "onSale">,
  overrides: Partial<StartOrderRequest> = {},
): StartOrderRequest =>
  startOrderRequestSchema.parse({
    priceId: onSale.price.id,
    autoRenew: false,
    name: BUYER_NAME,
    email: overrides.email ?? newEmail(),
    locale: "en",
    ...overrides,
  });

export const secretOf = ({ input }: LedgerInvoice): string => {
  const secret = new URL(input.redirectUrl).searchParams.get("secret");

  if (secret === null) {
    throw new Error("the return address of the invoice carries no secret");
  }

  return secret;
};

export const openOrder = async (
  stand: OrderStand,
  overrides: Partial<StartOrderRequest> = {},
): Promise<OpenedOrder> => {
  const request = requestOf(stand, overrides);
  const answer = await stand.orders.start(request);

  if (answer.outcome !== "PAGE") {
    throw new Error(`the start answered ${answer.outcome} and gave no page`);
  }

  const invoice = stand.payment.invoiceAt(answer.pageUrl);

  stand.clock.advance(MS_PER_MINUTE);

  return {
    answer,
    invoice,
    order: await readOrder(invoice.input.reference),
    secret: secretOf(invoice),
    email: request.email,
  };
};

export const payPage = (
  { clock }: Pick<PurchaseStand, "clock">,
  { invoice }: Pick<OpenedOrder, "invoice">,
): void => {
  const { storeCard } = invoice.input;
  const card: StoredCard | null = storeCard === null ? null : storedCardOf(storeCard.walletId);

  payInvoice(invoice, clock.now(), card);
};

export const tellOrder = (
  { payment, webhook }: Pick<PurchaseStand, "payment" | "webhook">,
  { invoice }: Pick<OpenedOrder, "invoice">,
): Promise<void> => webhook.receive(payment.tell(invoice));

export const payOrder = async (stand: OrderStand, opened: OpenedOrder): Promise<void> => {
  payPage(stand, opened);
  await tellOrder(stand, opened);
};

export type PaidOrder = OpenedOrder & { account: User };

export const buyAsStranger = async (
  stand: OrderStand,
  overrides: Partial<StartOrderRequest> = {},
): Promise<PaidOrder> => {
  const opened = await openOrder(stand, overrides);

  await payOrder(stand, opened);

  return { ...opened, account: await readAccount(opened.email) };
};

export type HolderOrder = { orderId: string; signInUrl: string; holder: User };

export const startAsHolder = async (
  stand: OrderStand,
  holder: User,
  overrides: Partial<StartOrderRequest> = {},
): Promise<HolderOrder> => {
  const answer = await stand.orders.start(requestOf(stand, { email: holder.email, ...overrides }));

  if (answer.outcome !== "SIGN_IN") {
    throw new Error(`the start answered ${answer.outcome} and not SIGN_IN`);
  }

  const orderId = new URL(answer.signInUrl).pathname.split("/").at(-1) ?? "";

  return { orderId, signInUrl: answer.signInUrl, holder };
};

export const linkIn = ({ text }: { text: string }): string => {
  const plainToken = LINK_IN_LETTER.exec(text)?.[1];

  if (plainToken === undefined) {
    throw new Error("the letter carries no link to set the password");
  }

  return plainToken;
};

export const sendLetters = async (
  { clock }: Pick<PurchaseStand, "clock">,
  mail: FakeEmail,
): Promise<FakeEmail["sent"]> => {
  const before = mail.sent.length;

  await sendList(mail, clock);

  return mail.sent.slice(before);
};

export const buyAsAthlete = async (
  stand: PurchaseStand,
  terms: Parameters<typeof createInvoicedPurchase>[1] = {},
): Promise<InvoicedPurchase> => {
  const paid = await createInvoicedPurchase(stand, terms);

  payPage(stand, paid);
  await tellOrder(stand, paid);

  return paid;
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const MEETING_MS = 1_500;
const QUEUE_LIMIT_MS = 5_000;

export const meetAtBank = ({ payment }: Pick<PurchaseStand, "payment">, size: number): void => {
  const meet = createBarrier(size);

  payment.hooks.beforeFetch = () => Promise.race([meet(), pause(MEETING_MS)]);
};

export const meetAfterReading = (
  { payment: { port } }: Pick<PurchaseStand, "payment">,
  size: number,
): void => {
  const meet = createBarrier(size);
  const fetchPurchase = port.fetchPurchase.bind(port);

  port.fetchPurchase = async (providerRef) => {
    const state = await fetchPurchase(providerRef);

    await Promise.race([meet(), pause(MEETING_MS)]);

    return state;
  };
};

export const queueBehind = async <T>(
  held: HeldTransaction,
  operations: (() => Promise<T>)[],
): Promise<PromiseSettledResult<T>[]> => {
  const running: Promise<PromiseSettledResult<T>[]>[] = [];

  try {
    for (const operation of operations) {
      const waitingBefore = await listLockWaiters();
      const settled = Promise.allSettled([operation()]);

      running.push(settled);
      await untilWaitsOrEnds(settled, waitingBefore, QUEUE_LIMIT_MS);
    }
  } finally {
    await held.commit();
  }

  return (await Promise.all(running)).flat();
};

export type OpenedCheckout = HolderOrder & {
  location: string;
  invoice: LedgerInvoice;
  purchase: Purchase;
  secret: string;
};

export const openCheckout = async (
  stand: OrderStand,
  { orderId, signInUrl, holder }: HolderOrder,
): Promise<OpenedCheckout> => {
  const { location } = await stand.orders.openForAthlete(orderId, holder.id);
  const invoice = stand.payment.invoiceAt(location);

  stand.clock.advance(MS_PER_MINUTE);

  return {
    orderId,
    signInUrl,
    holder,
    location,
    invoice,
    purchase: await cleanupRaw.purchase.findUniqueOrThrow({
      where: { id: invoice.input.reference },
    }),
    secret: secretOf(invoice),
  };
};

export const orderDataOf = ({
  onSale: { product, price },
}: Pick<PurchaseStand, "onSale">): Omit<Prisma.PurchaseOrderCreateManyInput, "email"> => ({
  stage: "OPEN",
  productId: product.id,
  priceId: price.id,
  autoRenew: false,
  amountCents: price.amountCents,
  currency: price.currency,
  periodCount: price.periodCount,
  periodUnit: price.periodUnit,
  name: "Test Crowd",
  locale: "en",
});

export type CrowdOrder = { id: string; email: string; invoice: LedgerInvoice };

export const createCrowdOfOrders = async (
  stand: PurchaseStand,
  createdAt: Date[],
): Promise<CrowdOrder[]> => {
  const crowd = createdAt.map((startedAt) => {
    const id = `crowd-order-${crypto.randomUUID()}`;
    const invoice = stand.payment.addInvoice({
      amountCents: stand.onSale.price.amountCents,
      currency: Currency.UAH,
      reference: id,
      description: stand.onSale.product.title,
      basketLine: { name: stand.onSale.product.title, code: stand.onSale.product.id },
      redirectUrl: `${SITE_URL}/purchase`,
      webhookUrl: `${PLATFORM_URL}/api/billing/monobank/webhook`,
      storeCard: null,
    });

    return { id, email: newEmail(), invoice, startedAt };
  });

  await cleanupRaw.purchaseOrder.createMany({
    data: crowd.map(({ id, email, invoice, startedAt }) => ({
      ...orderDataOf(stand),
      id,
      email,
      providerRef: invoice.providerRef,
      createdAt: startedAt,
    })),
  });

  return crowd;
};
