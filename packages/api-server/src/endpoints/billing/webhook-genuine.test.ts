import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  makeAdapterConfig,
  readWebhookCapture,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { createMonobankAdapter } from "../../infrastructure/payment/monobank-adapter";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { listEventsOf } from "../../test/payment-fixtures";
import { findTablesGrownSince, takeTableCensus } from "../../test/table-census";

import { type BillingWebhookApi, createBillingWebhookApi } from "./webhook";

const success = readWebhookCapture("success");
const processing = readWebhookCapture("processing");
const CAPTURED_INVOICE = { providerRef: "2609254jRCJHF2jM5rb3" };

const ids = createBillingFixtureIds();
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset().mockRejectedValue(new Error("no request may leave this test"));
});

afterEach(async () => {
  await listEventsOf(ids, CAPTURED_INVOICE);
  await cleanupBillingFixtures(ids);
});

const createWebhook = (): BillingWebhookApi => {
  const payment = createMonobankAdapter(makeAdapterConfig({ fetch: fetchMock }));

  return createBillingWebhookApi({ getPayment: () => payment });
};

describe("a message captured from Monobank", () => {
  it.each([
    ["success", success],
    ["processing", processing],
  ])("is believed and stored by its exact text: %s", async (_name, capture) => {
    await createWebhook().receive(capture);

    expect(await listEventsOf(ids, CAPTURED_INVOICE)).toMatchObject([
      {
        provider: "MONOBANK",
        payload: JSON.parse(capture.rawBody),
        processedAt: expect.any(Date),
      },
    ]);
  });

  it.each([
    ["one byte changed", { ...success, rawBody: success.rawBody.replace("100", "101") }],
    ["the line break at its end lost", { ...processing, rawBody: processing.rawBody.trimEnd() }],
    ["another message's signature", { ...success, signature: processing.signature }],
    ["an empty signature", { ...success, signature: "" }],
  ])("is refused with %s and leaves no row", async (_name, forged) => {
    const before = await takeTableCensus();

    expect(await outcomeOf(createWebhook().receive(forged))).toMatchObject({
      kind: "refused",
      code: "UNAUTHORIZED",
      statusCode: 401,
    });
    expect(await findTablesGrownSince(before)).toEqual([]);
  });
});
