import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { holdTransaction, outcomeOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  findAccount,
  listLiveLinksOf,
  listLiveResetLinksOf,
  listPurchasesFor,
  newEmail,
  readAccount,
  readOrder,
  takePicture,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  linkIn,
  openOrder,
  payPage,
  queueBehind,
  sendLetters,
  tellOrder,
} from "../../test/order-flows";
import { listPurchases } from "../../test/storefront-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";
import { iamPasswordResetApi } from "../iam/password-reset";
import * as resetSender from "../iam/send-password-reset-email";

const NEW_PASSWORD = "a new password 27";
const RACE_MS = 60_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const holdAccount = (userId: string) =>
  holdTransaction((tx) => tx.$executeRaw`SELECT 1 FROM users WHERE id = ${userId} FOR UPDATE`);

const inBothOrders = (one: string, other: string): [name: string, isFixFirst: boolean][] => [
  [one, true],
  [other, false],
];

const settledOf = async (operation: Promise<unknown>): Promise<unknown> => {
  const outcome = await outcomeOf(operation);

  return outcome.kind === "answered" ? outcome.answer : outcome.statusCode;
};

const ordered = <T>(isFixFirst: boolean, fix: T, other: T): T[] =>
  isFixFirst ? [fix, other] : [other, fix];

describe("a repair of an address beside a password being set", () => {
  it.each(inBothOrders("the repair asked first", "the password sent first"))(
    "has one winner: %s",
    async (_name, isFixFirst) => {
      const stand = await createOrderStand(ids);
      const { secret, account, order, email: wrong } = await buyAsStranger(stand);
      const [letter] = await sendLetters(stand, createFakeEmail());
      const plainToken = linkIn({ text: letter?.email.text ?? "" });
      const right = newEmail();
      let fixed: unknown;
      let consumed: unknown;

      await queueBehind(
        await holdAccount(account.id),
        ordered(
          isFixFirst,
          async () => {
            fixed = await settledOf(stand.orders.fixEmail({ secret, email: right }));
          },
          async () => {
            consumed = await settledOf(
              iamInviteTokenApi.consume(plainToken, { password: NEW_PASSWORD }),
            );
          },
        ),
      );

      const { email, password } = await cleanupRaw.user.findUniqueOrThrow({
        where: { id: account.id },
      });
      const isFixed = email === right;

      expect({
        fixed,
        isPasswordSet: password !== null,
        orderEmail: (await readOrder(order.id)).email,
      }).toEqual(
        isFixed
          ? { fixed: { outcome: "FIXED", email: right }, isPasswordSet: false, orderEmail: right }
          : { fixed: { outcome: "PASSWORD_SET" }, isPasswordSet: true, orderEmail: wrong },
      );
      expect(consumed).toEqual(isFixed ? 410 : { email: wrong, redirectTo: expect.any(String) });
    },
    RACE_MS,
  );
});

describe("a repair of an address beside a second payment for the old one", () => {
  it.each(inBothOrders("the repair asked first", "the payment told first"))(
    "has one winner: %s",
    async (_name, isFixFirst) => {
      const stand = await createOrderStand(ids);
      const first = await buyAsStranger(stand);
      const second = await openOrder(stand, { email: first.email });
      const right = newEmail();
      let fixed: unknown;

      payPage(stand, second);
      await queueBehind(
        await holdAccount(first.account.id),
        ordered(
          isFixFirst,
          async () => {
            fixed = await settledOf(stand.orders.fixEmail({ secret: first.secret, email: right }));
          },
          () => tellOrder(stand, second),
        ),
      );
      await tellOrder(stand, second);

      const atOldAddress = await readAccount(first.email);
      const [secondPurchase] = (await listPurchasesFor(stand)).filter(
        ({ id }) => id === second.order.id,
      );
      const isFixed = (await findAccount(right)) !== null;

      expect(secondPurchase).toMatchObject({ userId: atOldAddress.id, stage: "PAID" });
      expect(fixed).toEqual(
        isFixed ? { outcome: "FIXED", email: right } : { outcome: "WRITE_TO_US" },
      );
      expect(await listPurchases(first.account.id)).toHaveLength(isFixed ? 1 : 2);
      expect(atOldAddress.id === first.account.id).toBe(!isFixed);
      expect(await readOrder(second.order.id)).toMatchObject({ isAccountOpened: isFixed });
    },
    RACE_MS,
  );
});

describe("a repair of an address beside an account that appears at the new one", () => {
  it("is refused and writes nothing when that account is written first", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);
    const taken = newEmail();
    const before = await takePicture(account.id, order.id);
    const appearing = await holdTransaction((tx) =>
      tx.user.create({ data: { email: taken, name: "Test Rival", role: "ATHLETE" } }),
    );
    let fixed: unknown;

    await queueBehind(appearing, [
      async () => {
        fixed = await settledOf(stand.orders.fixEmail({ secret, email: taken }));
      },
    ]);

    expect(fixed).toEqual({ outcome: "WRITE_TO_US" });
    expect(await takePicture(account.id, order.id)).toEqual(before);
    expect(await readAccount(taken)).toMatchObject({ name: "Test Rival" });
  });

  it("ends in one account at the new address when that one is paid for at the same time", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);
    const wanted = newEmail();
    const ofOther = await openOrder(stand, { email: wanted });

    payPage(stand, ofOther);

    const [fixed] = await Promise.all([
      settledOf(stand.orders.fixEmail({ secret, email: wanted })),
      Promise.allSettled([tellOrder(stand, ofOther)]),
    ]);

    await tellOrder(stand, ofOther);

    const atNewAddress = await readAccount(wanted);
    const isFixed = atNewAddress.id === account.id;

    expect(fixed).toEqual(
      isFixed ? { outcome: "FIXED", email: wanted } : { outcome: "WRITE_TO_US" },
    );
    expect(await listPurchases(atNewAddress.id)).toHaveLength(isFixed ? 2 : 1);
    expect(await readOrder(ofOther.order.id)).toMatchObject({
      stage: "PAID",
      isAccountOpened: !isFixed,
    });
  });
});

describe("two repairs of one address at once", () => {
  it("have one winner, and the other is refused with 409", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);
    const addresses = [newEmail(), newEmail()];
    const answers: unknown[] = [];

    await queueBehind(
      await holdAccount(account.id),
      addresses.map((email, place) => async () => {
        answers[place] = await settledOf(stand.orders.fixEmail({ secret, email }));
      }),
    );

    const { email } = await cleanupRaw.user.findUniqueOrThrow({ where: { id: account.id } });

    expect(addresses).toContain(email);
    expect(answers).toEqual(
      addresses.map((address) => (address === email ? { outcome: "FIXED", email } : 409)),
    );
    expect(await readOrder(order.id)).toMatchObject({ email });
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
    expect(await sendLetters(stand, createFakeEmail())).toMatchObject([{ to: { email } }]);
  });
});

describe("a repair of an address beside a password reset asked for the old one", () => {
  it.each(inBothOrders("the repair asked first", "the reset asked first"))(
    "leaves no live link of the reset: %s",
    async (_name, isFixFirst) => {
      const stand = await createOrderStand(ids);
      const { secret, account, email: wrong } = await buyAsStranger(stand);
      const right = newEmail();
      let fixed: unknown;

      vi.spyOn(resetSender, "sendPasswordResetEmail").mockResolvedValue(undefined);
      await queueBehind(
        await holdAccount(account.id),
        ordered(
          isFixFirst,
          async () => {
            fixed = await settledOf(stand.orders.fixEmail({ secret, email: right }));
          },
          () => iamPasswordResetApi.request(wrong),
        ),
      );

      expect(fixed).toEqual({ outcome: "FIXED", email: right });
      expect(await listLiveResetLinksOf(account.id)).toEqual([]);
      expect(await readAccount(right)).toMatchObject({ id: account.id });
    },
    RACE_MS,
  );
});
