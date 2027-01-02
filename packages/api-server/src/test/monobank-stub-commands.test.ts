import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  INVOICE_STATUS_PATH,
  makePurchaseInput,
  TEST_MERCHANT_TOKEN,
} from "../infrastructure/payment/__fixtures__/monobank-fixtures";
import { createDefaultPayment } from "../infrastructure/payment/create-default-payment";
import type { PaymentPort, PurchaseState, SignedWebhook } from "../infrastructure/payment/port";

import { findFreePort, LOOPBACK, portOf } from "./local-ports";
import { type MonobankStub, startMonobankStub } from "./monobank-stub";

const NEXT_PAGE_PATH = "/stub/next-page";
const REFUND_PATH = "/stub/refund";
const SETTLE_TIMEOUT_MS = 5_000;

type Receiver = { url: string; messages: SignedWebhook[]; server: Server };

type Bank = { stub: MonobankStub; adapter: PaymentPort };

type OpenedInvoice = {
  reference: string;
  amountCents: number;
  providerRef: string;
  redirectUrl: string;
};

const startReceiver = async (): Promise<Receiver> => {
  const messages: SignedWebhook[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      messages.push({
        rawBody: Buffer.concat(chunks).toString("utf8"),
        signature: String(request.headers["x-sign"]),
      });
      response.end("{}");
    });
  });

  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));

  return { url: `http://${LOOPBACK}:${portOf(server.address())}/webhook`, messages, server };
};

const stubs: MonobankStub[] = [];
let receiver: Receiver;

beforeEach(async () => {
  receiver = await startReceiver();
});

afterEach(async () => {
  await Promise.all(stubs.splice(0).map((stub) => stub.stop()));
  receiver.server.closeAllConnections();
  await new Promise((resolve) => receiver.server.close(resolve));
});

const start = async (): Promise<Bank> => {
  const stub = await startMonobankStub({ port: await findFreePort() });

  stubs.push(stub);

  return {
    stub,
    adapter: createDefaultPayment({
      MONOBANK_API_URL: stub.url,
      MONOBANK_MERCHANT_TOKEN: TEST_MERCHANT_TOKEN,
    }),
  };
};

const command = ({ stub }: Bank, path: string, body: unknown): Promise<Response> =>
  fetch(new URL(path, stub.url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const choose = async (bank: Bank, kind: string): Promise<void> => {
  const reply = await command(bank, NEXT_PAGE_PATH, { kind });

  expect(reply.status).toBe(200);
  expect(await reply.json()).toEqual({ kind });
};

const openInvoice = async ({ adapter }: Bank): Promise<OpenedInvoice> => {
  const { reference, amountCents, ...input } = makePurchaseInput({
    reference: `page-${crypto.randomUUID()}`,
    webhookUrl: receiver.url,
  });

  return {
    reference,
    amountCents,
    ...(await adapter.createPurchase({ ...input, reference, amountCents })),
  };
};

const press = async ({ redirectUrl }: OpenedInvoice, label: "Pay" | "Decline"): Promise<void> => {
  const page = await (await fetch(redirectUrl)).text();
  const action = new RegExp(`action="([^"]+)"><button>${label}<`).exec(page)?.[1];

  if (action === undefined) {
    throw new Error(`the page of the bank has no button ${label}`);
  }

  const { status } = await fetch(action.replaceAll("&amp;", "&"), {
    method: "POST",
    redirect: "manual",
  });

  expect(status).toBe(303);
};

const messagesAbout = ({ adapter }: Bank, { reference }: OpenedInvoice): PurchaseState[] =>
  receiver.messages
    .map(({ rawBody }) => adapter.parseWebhook(rawBody))
    .filter((told) => told.reference === reference);

const isTold = (
  bank: Bank,
  invoice: OpenedInvoice,
  expected: Partial<PurchaseState>,
): Promise<void> =>
  vi.waitFor(
    () => {
      expect(messagesAbout(bank, invoice).at(-1)).toMatchObject(expected);
    },
    { timeout: SETTLE_TIMEOUT_MS },
  );

const payAsToday = async (bank: Bank): Promise<OpenedInvoice> => {
  const invoice = await openInvoice(bank);
  const { providerRef, amountCents } = invoice;

  await press(invoice, "Pay");
  expect(await bank.adapter.fetchPurchase(providerRef)).toMatchObject({
    status: "SUCCEEDED",
    amountCents,
  });
  await isTold(bank, invoice, { status: "SUCCEEDED", amountCents });

  return invoice;
};

describe("the outcome chosen for the next press of Pay", () => {
  it("PAID is a payment that the status and the message tell", async () => {
    const bank = await start();

    await choose(bank, "PAID");
    await payAsToday(bank);
  });

  it("PAID_MESSAGE_LOST is a payment that the status alone tells, for one press", async () => {
    const bank = await start();
    const invoice = await openInvoice(bank);

    await choose(bank, "PAID_MESSAGE_LOST");
    await press(invoice, "Pay");

    expect(await bank.adapter.fetchPurchase(invoice.providerRef)).toMatchObject({
      status: "SUCCEEDED",
      amountCents: invoice.amountCents,
    });

    await payAsToday(bank);
    expect(messagesAbout(bank, invoice)).toEqual([]);
  });

  it("HELD is a hold in the status and in the message, for one press", async () => {
    const bank = await start();
    const invoice = await openInvoice(bank);

    await choose(bank, "HELD");
    await press(invoice, "Pay");

    expect(await bank.adapter.fetchPurchase(invoice.providerRef)).toMatchObject({ status: "HELD" });
    await isTold(bank, invoice, { status: "HELD" });

    await payAsToday(bank);
  });

  it("WRONG_AMOUNT is a payment of another amount than the invoice's, for one press", async () => {
    const bank = await start();
    const invoice = await openInvoice(bank);

    await choose(bank, "WRONG_AMOUNT");
    await press(invoice, "Pay");

    const { status, amountCents } = await bank.adapter.fetchPurchase(invoice.providerRef);

    expect(status).toBe("SUCCEEDED");
    expect(amountCents).not.toBe(invoice.amountCents);
    await isTold(bank, invoice, { status, amountCents });

    await payAsToday(bank);
  });

  it.each([
    ["PAID_MESSAGE_LOST", "SUCCEEDED"],
    ["HELD", "HELD"],
    ["WRONG_AMOUNT", "SUCCEEDED"],
  ] as const)("is neither used nor changed by Decline: %s", async (kind, status) => {
    const bank = await start();
    const declined = await openInvoice(bank);
    const invoice = await openInvoice(bank);

    await choose(bank, kind);
    await press(declined, "Decline");

    expect(await bank.adapter.fetchPurchase(declined.providerRef)).toMatchObject({
      status: "FAILED",
      amountCents: declined.amountCents,
    });
    await isTold(bank, declined, { status: "FAILED" });

    await press(invoice, "Pay");

    const paid = await bank.adapter.fetchPurchase(invoice.providerRef);

    expect(paid.status).toBe(status);
    expect(paid.amountCents !== invoice.amountCents).toBe(kind === "WRONG_AMOUNT");

    await payAsToday(bank);

    if (kind === "PAID_MESSAGE_LOST") {
      expect(messagesAbout(bank, invoice)).toEqual([]);
    } else {
      await isTold(bank, invoice, { status, amountCents: paid.amountCents });
    }
  });

  it.each([
    ["a kind that a page does not have", { kind: "DECLINED" }],
    ["no kind", {}],
    ["no JSON", "PAID"],
  ])("is refused with 400 when the body does not fit: %s", async (_name, body) => {
    const bank = await start();

    expect((await command(bank, NEXT_PAGE_PATH, body)).status).toBe(400);
  });
});

describe("a refund at the local Monobank", () => {
  it("returns the whole amount of a paid invoice, answers with it as the bank shows it and sends its message", async () => {
    const bank = await start();
    const invoice = await payAsToday(bank);
    const reply = await command(bank, REFUND_PATH, { reference: invoice.reference });
    const refunded = { status: "REFUNDED", returnedCents: invoice.amountCents } as const;

    expect(reply.status).toBe(200);
    expect(await bank.adapter.fetchPurchase(invoice.providerRef)).toMatchObject(refunded);
    await isTold(bank, invoice, refunded);

    const shown = await fetch(
      new URL(`${INVOICE_STATUS_PATH}?invoiceId=${invoice.providerRef}`, bank.stub.url),
      { headers: { "X-Token": TEST_MERCHANT_TOKEN } },
    );

    expect(await reply.json()).toEqual(await shown.json());
  });

  it("is 404 for a reference that no invoice has, and leaves the others as they are", async () => {
    const bank = await start();
    const { providerRef } = await payAsToday(bank);

    expect((await command(bank, REFUND_PATH, { reference: "no-such-order" })).status).toBe(404);
    expect(await bank.adapter.fetchPurchase(providerRef)).toMatchObject({ status: "SUCCEEDED" });
  });

  it("is 400 for an invoice that waits for its payment, which can still be paid", async () => {
    const bank = await start();
    const invoice = await openInvoice(bank);

    expect((await command(bank, REFUND_PATH, { reference: invoice.reference })).status).toBe(400);
    await press(invoice, "Pay");
    expect(await bank.adapter.fetchPurchase(invoice.providerRef)).toMatchObject({
      status: "SUCCEEDED",
    });
  });

  it("is 400 for a declined invoice, which stays declined", async () => {
    const bank = await start();
    const invoice = await openInvoice(bank);

    await press(invoice, "Decline");

    expect((await command(bank, REFUND_PATH, { reference: invoice.reference })).status).toBe(400);
    expect(await bank.adapter.fetchPurchase(invoice.providerRef)).toMatchObject({
      status: "FAILED",
    });
  });

  it.each([
    ["no reference", {}],
    ["a reference that is no text", { reference: 7 }],
    ["no JSON", "page-1"],
  ])("is 400 when the body does not fit: %s", async (_name, body) => {
    const bank = await start();

    expect((await command(bank, REFUND_PATH, body)).status).toBe(400);
  });
});
