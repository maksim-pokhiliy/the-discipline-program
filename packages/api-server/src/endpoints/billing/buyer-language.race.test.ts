import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { readLanguageOf } from "../../test/buyer-language-fixtures";
import { holdTransaction, outcomeOf, untilBlockedOrSettled } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createLink,
  createOrderStand,
  createResetLink,
  listLiveLinksOf,
  type OrderStand,
} from "../../test/order-fixtures";
import {
  openCheckout,
  type OpenedCheckout,
  type OpenedOrder,
  openOrder,
  payPage,
  queueBehind,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import {
  hasPassword,
  holdRowOfAccount,
  openPasswordDoor,
  PASSWORD_DOORS,
} from "../../test/password-doors";
import { listTransactions } from "../../test/payment-fixtures";
import { lockAccountLinks } from "../iam/invite-token";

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

type Paid = { userId: string; opened: Pick<OpenedOrder | OpenedCheckout, "invoice"> };

const PAYERS: [name: string, open: (stand: OrderStand) => Promise<Paid>][] = [
  [
    "a holder of an account",
    async (stand) => {
      const holder = await createHolder(ids);
      const started = await startAsHolder(stand, holder, { locale: "uk" });

      return { userId: holder.id, opened: await openCheckout(stand, started) };
    },
  ],
  [
    "a buyer without a password",
    async (stand) => {
      const { id, email } = await createAccount(ids);

      return { userId: id, opened: await openOrder(stand, { email, locale: "uk" }) };
    },
  ],
];

const listLockedRowsOf = async (userId: string): Promise<string[]> => {
  const rows: [name: string, take: () => Promise<unknown>][] = [
    [
      "the invitation",
      () =>
        cleanupRaw.$queryRaw`SELECT 1 FROM app_user_invite_tokens WHERE "userId" = ${userId} FOR UPDATE NOWAIT`,
    ],
    [
      "the reset",
      () =>
        cleanupRaw.$queryRaw`SELECT 1 FROM app_password_reset_tokens WHERE "userId" = ${userId} FOR UPDATE NOWAIT`,
    ],
    [
      "the account",
      () => cleanupRaw.$queryRaw`SELECT 1 FROM users WHERE id = ${userId} FOR NO KEY UPDATE NOWAIT`,
    ],
  ];
  const locked: string[] = [];

  for (const [name, take] of rows) {
    try {
      await take();
    } catch (error) {
      if (!String(error).includes("55P03")) {
        throw error;
      }

      locked.push(name);
    }
  }

  return locked;
};

describe("a payment in a language while the links of the account are in other hands", () => {
  it.each(PAYERS)(
    "waits for them before it touches a link or the account: %s",
    async (_name, open) => {
      const stand = await createOrderStand(ids);
      const { userId, opened } = await open(stand);

      await createLink(userId, { createdAt: stand.clock.now() });
      await createResetLink(userId, stand.clock.now());
      payPage(stand, opened);

      const held = await holdTransaction((tx) => lockAccountLinks(tx, userId));
      const paying = tellOrder(stand, opened);

      try {
        expect(await untilBlockedOrSettled("pg_advisory_xact_lock", paying)).toBe("blocked");
        expect(await listLockedRowsOf(userId)).toEqual([]);
        expect(await readLanguageOf(userId)).toBeNull();
      } finally {
        await held.commit();
        await Promise.allSettled([paying]);
      }

      await paying;

      expect(await listTransactions(userId)).toHaveLength(1);
      expect(await readLanguageOf(userId)).toBe("uk");
    },
    RACE_MS,
  );
});
