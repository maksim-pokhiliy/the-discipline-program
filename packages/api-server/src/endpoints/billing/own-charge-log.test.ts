import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { jsonResponse } from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import {
  answerChargesWith,
  declineCharges,
  payCharges,
  runOf,
} from "../../test/billing-run-fixtures";
import {
  challengeCharges,
  createInGrace,
  invoiceOfLastCharge,
  openConfirmation,
  retry,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { type PurchaseStand } from "../../test/purchase-stand";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const secretsOf = ({ buyer }: PurchaseStand): string[] => [
  CARD_TOKEN,
  buyer.email,
  buyer.name ?? "no name",
];

const answerWithEcho =
  (status: number) =>
  (stand: PurchaseStand): void =>
    answerChargesWith(stand, async () =>
      jsonResponse(status, { errCode: "1001", errText: secretsOf(stand).join(" ") }),
    );

const ENDS: [name: string, setBank: (stand: PurchaseStand) => void, told: object][] = [
  ["paid", payCharges, { answer: { outcome: "PAID" } }],
  ["declined", declineCharges, { answer: { outcome: "DECLINED" } }],
  ["to be confirmed", challengeCharges, { answer: { outcome: "CONFIRM" } }],
  ["refused with a 400", answerWithEcho(400), { answer: { outcome: "IN_PROGRESS" } }],
  ["refused with a 401", answerWithEcho(401), { code: "PAYMENTS_UNAVAILABLE" }],
  ["met by a 500", answerWithEcho(500), { answer: { outcome: "IN_PROGRESS" } }],
];

describe("what an own attempt tells", () => {
  it.each(ENDS)(
    "holds no card, address or name in the answer, the log or an error: %s",
    async (_name, setBank, told) => {
      const { stand } = await createInGrace(ids);

      setBank(stand);

      const outcome = await retryOutcome(stand);

      expect(outcome).toMatchObject(told);

      const texts = [outcome, observers.lines, observers.reports].map(textOf).join("\n");

      for (const secret of secretsOf(stand)) {
        expect(texts).not.toContain(secret);
      }
    },
  );

  it("names the bank's page to the athlete and in no line of the log", async () => {
    const { stand } = await createInGrace(ids);
    const { pageUrl, expiresAt } = await openConfirmation(stand);

    expect(pageUrl).toBe((await invoiceOfLastCharge(stand)).pageUrl);

    await retry(stand);
    stand.clock.set(expiresAt);
    await runOf(stand);
    await retry(stand);

    expect(observers.lines).not.toEqual([]);
    expect(textOf([observers.lines, observers.reports])).not.toContain(pageUrl);
  });
});
