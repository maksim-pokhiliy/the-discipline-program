import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type MonitoringPort, setMonitoring, withPublicRoute } from "@repo/api-routes";

import { createMonobankAdapter } from "../../infrastructure/payment";
import {
  jsonResponse,
  makeAdapterConfig,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { type PaymentPort } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { createUnansweredCharge } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { MS_PER_HOUR } from "../../test/purchase-stand";

import { createBillingWebhookApi } from "./webhook";

const BANK_TEXT = "SYNTHETIC-TEXT-OF-THE-BANK";
const BANK_CODE = "SYNTHETIC-CODE-OF-THE-BANK";
const ADDRESS = "https://platform.example.test/api/billing/monobank/webhook";

const ids = createBillingFixtureIds();
const captured: unknown[] = [];

const monitoring: MonitoringPort = {
  captureException: (error, context) => {
    captured.push({ error, context });

    return "captured";
  },
  captureMessage: () => "",
  setUser: () => undefined,
  setContext: () => undefined,
  flush: async () => true,
};

let observers: BillingObservers;

beforeEach(() => {
  captured.length = 0;
  setMonitoring(monitoring);
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const refusing = (status: number): PaymentPort =>
  createMonobankAdapter(
    makeAdapterConfig({
      webhookPublicKey: undefined,
      fetch: async () => jsonResponse(status, { errCode: BANK_CODE, errText: BANK_TEXT }),
    }),
  );

const DOORS: [name: string, method: "fetchPurchase" | "verifyWebhook"][] = [
  ["the status", "fetchPurchase"],
  ["the key of the signature", "verifyWebhook"],
];

const CASES = DOORS.flatMap(([asked, method]) =>
  [
    { status: 400, answered: 500 },
    { status: 403, answered: 500 },
    { status: 500, answered: 502 },
  ].map((refusal) => ({ asked, method, ...refusal })),
);

describe("the words of the bank in a refusal that a message meets", () => {
  it.each(CASES)(
    "are in no log line, event or answer: $asked, $status",
    async ({ method, status, answered }) => {
      const { stand, invoice } = await createUnansweredCharge(ids, { ageMs: MS_PER_HOUR });
      const payment = { ...stand.payment.port, [method]: refusing(status)[method] };
      const webhook = createBillingWebhookApi({ getPayment: () => payment, now: stand.clock.now });

      payInvoice(invoice, stand.clock.now());

      const { rawBody } = stand.payment.tell(invoice);
      const signature =
        method === "verifyWebhook" ? "MAYCAQECAQE=" : stand.payment.sign(rawBody).signature;
      const route = withPublicRoute(async (request) => {
        await webhook.receive({ rawBody: await request.text(), signature });

        return Response.json({ received: true });
      });
      const response = await route(new Request(ADDRESS, { method: "POST", body: rawBody }), {
        params: Promise.resolve({}),
      });

      expect(response.status).toBe(answered);
      expect(captured).toHaveLength(1);
      expect(observers.linesOf("API Error")).toHaveLength(1);

      const said = textOf([observers.lines, observers.reports, captured, await response.text()]);

      expect(said).not.toContain(BANK_TEXT);
      expect(said).not.toContain(BANK_CODE);
    },
  );
});
