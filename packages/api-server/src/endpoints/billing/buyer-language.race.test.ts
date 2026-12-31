import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { readLanguageOf } from "../../test/buyer-language-fixtures";
import { outcomeOf } from "../../test/concurrency";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  listLiveLinksOf,
} from "../../test/order-fixtures";
import { openOrder, payPage, queueBehind, tellOrder } from "../../test/order-flows";
import {
  hasPassword,
  holdRowOfAccount,
  openPasswordDoor,
  PASSWORD_DOORS,
} from "../../test/password-doors";
import { listTransactions } from "../../test/payment-fixtures";

const RACE_MS = 60_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const TURNS = PASSWORD_DOORS.flatMap((door) =>
  ["the payment", "the password"].map((first) => ({ door, first })),
);

const settledOf = async (operation: Promise<unknown>): Promise<string> => {
  const outcome = await outcomeOf(operation);

  return outcome.kind === "answered" ? "answered" : `refused ${outcome.statusCode}`;
};

describe("a payment in a language beside a password that is being set", () => {
  it.each(TURNS)(
    "is recorded, and neither stops the other: by $door, $first goes first",
    async ({ door, first }) => {
      const stand = await createOrderStand(ids);
      const { id, email } = await createAccount(ids);
      const setPassword = await openPasswordDoor(door, id);
      const opened = await openOrder(stand, { email, locale: "uk" });
      const ends: Record<string, string> = {};

      payPage(stand, opened);

      const pay = async () => {
        ends["payment"] = await settledOf(tellOrder(stand, opened));
      };
      const setIt = async () => {
        ends["password"] = await settledOf(setPassword());
      };

      const results = await queueBehind(
        await holdRowOfAccount(id),
        first === "the payment" ? [pay, setIt] : [setIt, pay],
      );

      const isPasswordSet = await hasPassword(id);

      expect(results.map(({ status }) => status)).toEqual(["fulfilled", "fulfilled"]);
      expect(ends["payment"]).toBe("answered");
      expect(await listTransactions(id)).toHaveLength(1);
      expect(await readLanguageOf(id)).toBe("uk");
      expect(ends["password"]).toBe(isPasswordSet ? "answered" : "refused 410");

      if (door === "an invitation") {
        expect(await listLiveLinksOf(id)).toHaveLength(isPasswordSet ? 0 : 1);
      }
    },
    RACE_MS,
  );
});
