import { createServer, type Server } from "node:http";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@repo/errors";

import {
  makeChargeInput,
  makePurchaseInput,
  TEST_MERCHANT_TOKEN,
} from "../infrastructure/payment/__fixtures__/monobank-fixtures";
import { createDefaultPayment } from "../infrastructure/payment/create-default-payment";
import type {
  ChargeStoredCardInput,
  PaymentPort,
  PurchaseState,
  SignedWebhook,
  StatementEntry,
} from "../infrastructure/payment/port";

import { findFreePort, LOOPBACK, portOf } from "./local-ports";
import { type MonobankStub, type NextCharge, startMonobankStub } from "./monobank-stub";

const MS_PER_HOUR = 3_600_000;
const SETTLE_TIMEOUT_MS = 5_000;

type Receiver = { url: string; messages: SignedWebhook[]; server: Server };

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

const start = async (): Promise<{ stub: MonobankStub; adapter: PaymentPort }> => {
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

const chargeInput = (): ChargeStoredCardInput =>
  makeChargeInput({ reference: `charge-${crypto.randomUUID()}`, webhookUrl: receiver.url });

const listedPayments = (adapter: PaymentPort): Promise<StatementEntry[]> =>
  adapter.listPayments({
    from: new Date(Date.now() - MS_PER_HOUR),
    to: new Date(Date.now() + MS_PER_HOUR),
  });

const settledAs = (
  adapter: PaymentPort,
  providerRef: string,
  expected: Partial<PurchaseState>,
): Promise<void> =>
  vi.waitFor(
    async () => {
      expect(await adapter.fetchPurchase(providerRef)).toMatchObject(expected);
    },
    { timeout: SETTLE_TIMEOUT_MS },
  );

const messageOf = (reference: string, status: string): Promise<SignedWebhook> =>
  vi.waitFor(
    () => {
      const found = receiver.messages.find(({ rawBody }) => {
        const body: unknown = JSON.parse(rawBody);

        return expect.objectContaining({ reference, status }).asymmetricMatch(body);
      });

      if (found === undefined) {
        throw new Error(`no message tells ${status} of ${reference}`);
      }

      return found;
    },
    { timeout: SETTLE_TIMEOUT_MS },
  );

beforeEach(async () => {
  receiver = await startReceiver();
});

afterEach(async () => {
  await Promise.all(stubs.splice(0).map((stub) => stub.stop()));
  receiver.server.closeAllConnections();
  await new Promise((resolve) => receiver.server.close(resolve));
});

describe("the adapter of the product over the local Monobank", () => {
  it("creates, reads and removes an invoice", async () => {
    const { stub, adapter } = await start();
    const input = makePurchaseInput({ webhookUrl: receiver.url });
    const { providerRef, redirectUrl } = await adapter.createPurchase(input);

    expect(await adapter.fetchPurchase(providerRef)).toMatchObject({
      providerRef,
      status: "AWAITING_PAYMENT",
      amountCents: input.amountCents,
      currency: input.currency,
      reference: input.reference,
      failureCode: null,
    });
    expect(new URL(redirectUrl).origin).toBe(new URL(stub.url).origin);
    expect((await fetch(redirectUrl)).status).toBe(200);

    await adapter.removePurchase(providerRef);

    expect(await adapter.fetchPurchase(providerRef)).toMatchObject({ status: "EXPIRED" });
  });

  it("charges a card and finds the charge in the statement by its reference", async () => {
    const { stub, adapter } = await start();
    const input = chargeInput();

    stub.chooseNextCharge({ kind: "PAID" });

    const { providerRef } = await adapter.chargeStoredCard(input);

    expect(await listedPayments(adapter)).toContainEqual({
      providerRef,
      reference: input.reference,
    });
  });

  it("verifies the message of a paid charge, and refuses it with another body", async () => {
    const { stub, adapter } = await start();
    const input = chargeInput();

    stub.chooseNextCharge({ kind: "PAID" });

    const { providerRef } = await adapter.chargeStoredCard(input);
    const message = await messageOf(input.reference, "success");

    expect(await adapter.verifyWebhook(message)).toBe(true);
    expect(adapter.parseWebhook(message.rawBody)).toMatchObject({
      providerRef,
      status: "SUCCEEDED",
      reference: input.reference,
    });
    expect(
      await adapter.verifyWebhook({ ...message, rawBody: message.rawBody.replace("success", "x") }),
    ).toBe(false);
  });
});

describe("the outcome chosen for the next charge", () => {
  it("is a paid invoice", async () => {
    const { stub, adapter } = await start();
    const input = chargeInput();

    stub.chooseNextCharge({ kind: "PAID" });

    const { providerRef, challengeUrl } = await adapter.chargeStoredCard(input);

    await settledAs(adapter, providerRef, {
      status: "SUCCEEDED",
      amountCents: input.amountCents,
      reference: input.reference,
    });
    expect(challengeUrl).toBeNull();
  });

  it.each<[string, (stub: MonobankStub, outcome: NextCharge) => Promise<unknown>]>([
    ["by the program", async (stub, outcome) => stub.chooseNextCharge(outcome)],
    [
      "by a request to the stub",
      (stub, outcome) =>
        fetch(new URL("/stub/next-charge", stub.url), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(outcome),
        }),
    ],
  ])("is a decline with the given code when chosen %s", async (_name, choose) => {
    const { stub, adapter } = await start();

    await choose(stub, { kind: "DECLINED", failureCode: "59" });

    const { providerRef } = await adapter.chargeStoredCard(chargeInput());

    await settledAs(adapter, providerRef, { status: "FAILED", failureCode: "59" });
  });

  it("is a challenge", async () => {
    const { stub, adapter } = await start();

    stub.chooseNextCharge({ kind: "CHALLENGE" });

    expect(await adapter.chargeStoredCard(chargeInput())).toMatchObject({
      status: "PROCESSING",
      challengeUrl: expect.stringMatching(/^https?:/),
    });
  });

  it.each([400, 401, 429, 503])("is the HTTP status %i", async (status) => {
    const { stub, adapter } = await start();

    stub.chooseNextCharge({ kind: "HTTP_STATUS", status });

    await expect(adapter.chargeStoredCard(chargeInput())).rejects.toMatchObject({
      details: { status },
    });
  });

  it("is no answer to a charge that stands in the statement", async () => {
    const { stub, adapter } = await start();
    const input = chargeInput();

    stub.chooseNextCharge({ kind: "NO_ANSWER" });

    const error: unknown = await adapter.chargeStoredCard(input).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).not.toHaveProperty("details.status");
    expect(error).not.toHaveProperty("details.issues");
    expect((await listedPayments(adapter)).map(({ reference }) => reference)).toContain(
      input.reference,
    );
  });

  it("is a paid invoice that no message tells of", async () => {
    const { stub, adapter } = await start();
    const lost = chargeInput();
    const told = chargeInput();

    stub.chooseNextCharge({ kind: "PAID_MESSAGE_LOST" });

    const { providerRef } = await adapter.chargeStoredCard(lost);

    await settledAs(adapter, providerRef, { status: "SUCCEEDED" });
    stub.chooseNextCharge({ kind: "PAID" });
    await adapter.chargeStoredCard(told);
    await messageOf(told.reference, "success");

    expect(receiver.messages.filter(({ rawBody }) => rawBody.includes(lost.reference))).toEqual([]);
  });
});
