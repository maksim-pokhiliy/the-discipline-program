import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@repo/shared";

import {
  makeChargeInput,
  TEST_MERCHANT_TOKEN,
  WALLET_PAYMENT_PATH,
} from "../infrastructure/payment/__fixtures__/monobank-fixtures";
import { createDefaultPayment } from "../infrastructure/payment/create-default-payment";
import type { PaymentPort } from "../infrastructure/payment/port";

import { findFreePort, LOOPBACK } from "./local-ports";
import { type MonobankStub, startMonobankStub } from "./monobank-stub";

const RETURN_URL = "https://platform.example.test/athlete/profile";
const UNHEARD_WEBHOOK_URL = `http://${LOOPBACK}:9/webhook`;
const MS_PER_HOUR = 3_600_000;

const stubs: MonobankStub[] = [];

beforeEach(() => {
  vi.spyOn(logger, "warn").mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(stubs.splice(0).map((stub) => stub.stop()));
});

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

const listedReferences = async (adapter: PaymentPort): Promise<(string | null)[]> => {
  const entries = await adapter.listPayments({
    from: new Date(Date.now() - MS_PER_HOUR),
    to: new Date(Date.now() + MS_PER_HOUR),
  });

  return entries.map(({ reference }) => reference);
};

const chargeBody = (fields: Record<string, unknown>): Record<string, unknown> => ({
  cardToken: "synthetic-card-token-01",
  amount: 4_900,
  ccy: 980,
  merchantPaymInfo: {
    reference: "synthetic-charge",
    destination: "Discipline program, 4 weeks",
    basketOrder: [
      { name: "Program", qty: 1, sum: 4_900, total: 4_900, unit: "шт.", code: "program" },
    ],
  },
  paymentType: "debit",
  webHookUrl: UNHEARD_WEBHOOK_URL,
  ...fields,
});

const sendCharge = ({ url }: MonobankStub, fields: Record<string, unknown>): Promise<Response> =>
  fetch(new URL(WALLET_PAYMENT_PATH, url), {
    method: "POST",
    headers: { "content-type": "application/json", "X-Token": TEST_MERCHANT_TOKEN },
    body: JSON.stringify(chargeBody(fields)),
  });

describe("a stored-card charge at the local Monobank", () => {
  it.each([
    ["the client's without a return address", { initiationKind: "client" }],
    [
      "the merchant's with a return address",
      { initiationKind: "merchant", redirectUrl: RETURN_URL },
    ],
  ])("is refused and leaves no invoice: %s", async (_name, fields) => {
    const { stub, adapter } = await start();
    const reply = await sendCharge(stub, fields);

    expect(reply.ok).toBe(false);
    expect(reply.status).toBeLessThan(500);
    expect(await listedReferences(adapter)).toEqual([]);
  });

  it.each([
    ["the client's with a return address", { initiationKind: "client", redirectUrl: RETURN_URL }],
    ["the merchant's without one", { initiationKind: "merchant" }],
  ])("is taken: %s", async (_name, fields) => {
    const { stub, adapter } = await start();

    expect((await sendCharge(stub, fields)).status).toBe(200);
    expect(await listedReferences(adapter)).toEqual(["synthetic-charge"]);
  });
});

const openPageOfBank = async () => {
  const { stub, adapter } = await start();

  stub.chooseNextCharge({ kind: "CHALLENGE" });

  const { providerRef, challengeUrl } = await adapter.chargeStoredCard(
    makeChargeInput({ customerReturnUrl: RETURN_URL, webhookUrl: UNHEARD_WEBHOOK_URL }),
  );

  if (challengeUrl === null) {
    throw new Error("the charge got no page of the bank");
  }

  return { adapter, providerRef, challengeUrl };
};

const press = async (pageUrl: string, label: string): Promise<Response> => {
  const page = await (await fetch(pageUrl)).text();
  const action = new RegExp(`action="([^"]+)"><button>${label}<`).exec(page)?.[1];

  if (action === undefined) {
    throw new Error(`the page of the bank has no button ${label}`);
  }

  return fetch(action.replaceAll("&amp;", "&"), { method: "POST", redirect: "manual" });
};

const BUTTONS = [
  ["Pay", "SUCCEEDED"],
  ["Decline", "FAILED"],
] as const;

describe("the confirmation page of a client's charge", () => {
  it.each(BUTTONS)("leads back to the return address after %s", async (label, status) => {
    const { adapter, providerRef, challengeUrl } = await openPageOfBank();
    const reply = await press(challengeUrl, label);

    expect(reply.headers.get("location")).toBe(RETURN_URL);
    expect(await adapter.fetchPurchase(providerRef)).toMatchObject({ status });
  });

  it("can still be paid after its removal was asked for", async () => {
    const { adapter, providerRef, challengeUrl } = await openPageOfBank();

    await adapter.removePurchase(providerRef).catch(() => undefined);

    expect(await adapter.fetchPurchase(providerRef)).toMatchObject({ status: "PROCESSING" });
    expect((await press(challengeUrl, "Pay")).headers.get("location")).toBe(RETURN_URL);
    expect(await adapter.fetchPurchase(providerRef)).toMatchObject({ status: "SUCCEEDED" });
  });
});
