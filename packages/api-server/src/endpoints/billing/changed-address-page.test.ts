import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { changeUser, createAdminOf, readUser, tokenInLetter } from "../../test/changed-address";
import { holdTransaction } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { raceBehind } from "../../test/lock-queue";
import {
  cleanupOrderFixtures,
  createLink,
  createOrderStand,
  deleteAccount,
  newEmail,
  setPassword,
  takePicture,
  useUpLetters,
} from "../../test/order-fixtures";
import { buyAsStranger, linkIn, sendLetters } from "../../test/order-flows";
import { mail } from "../../test/scripted-mail";
import { iamInviteTokenApi } from "../iam/invite-token";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const setAddress = (userId: string, email: string) =>
  cleanupRaw.user.update({ where: { id: userId }, data: { email } });

const buyAndMove = async () => {
  const stand = await createOrderStand(ids);
  const bought = await buyAsStranger(stand);
  const admin = await createAdminOf(ids);
  const to = newEmail();

  await sendLetters(stand, createFakeEmail());
  await setAddress(bought.account.id, to);
  await createLink(bought.account.id, { createdAt: new Date(), createdByAdminId: admin.id });

  return { ...bought, stand, admin, to };
};

const OF_BUYER = { state: "RECEIVED" };

describe("the page of a purchase whose account has another address than the order", () => {
  it("says that there is no password and names no address", async () => {
    const { stand, secret, to } = await buyAndMove();
    const answer = await stand.orders.readStatus(secret);

    expect(answer).toMatchObject({ ...OF_BUYER, account: { hasPassword: false, email: null } });
    expect(JSON.stringify(answer)).not.toContain(to);
  });

  it("names the address again once it is changed back", async () => {
    const { stand, account, email, secret } = await buyAndMove();

    expect(await stand.orders.readStatus(secret)).toMatchObject({ account: { email: null } });

    await setAddress(account.id, email);

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      ...OF_BUYER,
      account: { hasPassword: false, email },
    });
  });

  it("answers WRITE_TO_US when the address moves away while the old one is asked for", async () => {
    const stand = await createOrderStand(ids);
    const { account, email, order, secret } = await buyAsStranger(stand);
    const to = newEmail();
    const before = await takePicture(account.id, order.id);
    const held = await holdTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${account.id}`}))`;
      await tx.user.update({ where: { id: account.id }, data: { email: to } });
    });
    const [fixed] = await raceBehind(held, [() => stand.orders.fixEmail({ secret, email })]);

    expect(fixed).toEqual({ kind: "answered", answer: { outcome: "WRITE_TO_US" } });

    const after = await takePicture(account.id, order.id);

    expect(after.links).toEqual(before.links);
    expect(after.letters).toEqual(before.letters);
    expect(after.order).toEqual(before.order);
  });
});

describe("the page of a purchase beside today's answers", () => {
  it("names the address that the buyer repaired himself", async () => {
    const stand = await createOrderStand(ids);
    const { secret } = await buyAsStranger(stand);
    const repaired = newEmail();

    await stand.orders.fixEmail({ secret, email: repaired });

    expect(await stand.orders.readStatus(secret)).toMatchObject({
      ...OF_BUYER,
      account: { hasPassword: false, email: repaired },
    });
  });

  it("names no address of an account with a password that was moved", async () => {
    const { stand, account, email, secret, to } = await buyAndMove();

    await setPassword(account.id);

    const answer = await stand.orders.readStatus(secret);

    expect(answer).toMatchObject({ ...OF_BUYER, account: { hasPassword: true } });
    expect(JSON.stringify(answer)).not.toContain(to);
    expect(JSON.stringify(answer)).not.toContain(email);
  });
});

type Moved = Awaited<ReturnType<typeof buyAndMove>>;

const NOTHING_WRITTEN: [name: string, answer: unknown, ask: (moved: Moved) => Promise<unknown>][] =
  [
    [
      "an address of his own",
      { outcome: "WRITE_TO_US" },
      ({ stand, secret }) => stand.orders.fixEmail({ secret, email: newEmail() }),
    ],
    [
      "the address of the order",
      { outcome: "WRITE_TO_US" },
      ({ stand, secret, email }) => stand.orders.fixEmail({ secret, email }),
    ],
    [
      "an address, once there is a password",
      { outcome: "PASSWORD_SET" },
      async ({ stand, secret, account }) => {
        await setPassword(account.id);

        return stand.orders.fixEmail({ secret, email: newEmail() });
      },
    ],
    [
      "the letter again, once there is a password",
      { outcome: "PASSWORD_SET" },
      async ({ stand, secret, account }) => {
        await setPassword(account.id);

        return stand.orders.sendLetter(secret);
      },
    ],
  ];

const lettersAndLinksOf = async ({ account, order }: Moved) => {
  const { links, letters, order: row } = await takePicture(account.id, order.id);

  return { links, letters, row };
};

describe("what a buyer asks for after his address was changed", () => {
  it.each(NOTHING_WRITTEN)("writes nothing: %s", async (_name, answer, ask) => {
    const moved = await buyAndMove();
    const before = await lettersAndLinksOf(moved);

    expect(await ask(moved)).toEqual(answer);
    expect(await lettersAndLinksOf(moved)).toEqual(before);
    expect(await readUser(moved.account.id)).toMatchObject({ email: moved.to });
  });

  it("is a letter to exactly the present address when he types that one", async () => {
    const { stand, secret, to } = await buyAndMove();

    expect(await stand.orders.fixEmail({ secret, email: to })).toEqual({
      outcome: "FIXED",
      email: to,
    });

    const [letter, ...others] = await sendLetters(stand, createFakeEmail());

    expect(others).toEqual([]);
    expect(letter?.to).toEqual({ email: to });
    await expect(
      iamInviteTokenApi.validate(linkIn({ text: letter?.email.text ?? "" })),
    ).resolves.toMatchObject({ email: to });
  });

  it.each<[name: string, ask: (moved: Moved) => Promise<unknown>]>([
    [
      "by the present address",
      ({ stand, secret, to }) => stand.orders.fixEmail({ secret, email: to }),
    ],
    ["by the button", ({ stand, secret }) => stand.orders.sendLetter(secret)],
  ])("is 429 past the limit of the day: %s", async (_name, ask) => {
    const moved = await buyAndMove();

    await useUpLetters(moved.account.id, moved.stand.clock.now());

    await expect(ask(moved)).rejects.toMatchObject({ statusCode: 429 });
  });

  it.each<[name: string, ask: (moved: Moved) => Promise<unknown>]>([
    ["the address", ({ stand, secret }) => stand.orders.fixEmail({ secret, email: newEmail() })],
    ["the letter", ({ stand, secret }) => stand.orders.sendLetter(secret)],
    ["the state", ({ stand, secret }) => stand.orders.readStatus(secret)],
  ])("is 404 once the user is deleted: %s", async (_name, ask) => {
    const moved = await buyAndMove();
    const user: User = moved.account;

    await deleteAccount(user, new Date());

    await expect(ask(moved)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("a purchase whose address an admin changed", () => {
  const buyAndChange = async () => {
    const stand = await createOrderStand(ids);
    const bought = await buyAsStranger(stand);
    const [letter] = await sendLetters(stand, createFakeEmail());
    const admin = await createAdminOf(ids);
    const to = newEmail();

    await changeUser(admin.id, bought.account.id, { email: to });

    return { ...bought, stand, to, oldLink: linkIn({ text: letter?.email.text ?? "" }) };
  };

  it("keeps the address and the name of the order and shows no new address", async () => {
    const { stand, account, order, secret, to } = await buyAndChange();
    const answer = await stand.orders.readStatus(secret);

    expect(answer).toMatchObject({ ...OF_BUYER, account: { hasPassword: false, email: null } });
    expect(JSON.stringify(answer)).not.toContain(to);

    const row = await cleanupRaw.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } });

    expect(row).toMatchObject({ email: account.email, name: order.name });
  });

  it("brings no letter through the dead link of the old mailbox", async () => {
    const { stand, account, order, oldLink } = await buyAndChange();
    const before = await takePicture(account.id, order.id);

    await expect(stand.orders.sendLetterByLink(oldLink)).rejects.toMatchObject({
      statusCode: 410,
    });
    expect(await takePicture(account.id, order.id)).toEqual(before);
  });

  it("brings a new letter to the present address through the admin's link once that is dead", async () => {
    const { stand, account, to } = await buyAndChange();
    const plainToken = tokenInLetter(mail.takeOne());

    await cleanupRaw.userInviteToken.updateMany({
      where: { userId: account.id, consumedAt: null },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await stand.orders.sendLetterByLink(plainToken);

    expect((await sendLetters(stand, createFakeEmail())).map((letter) => letter.to)).toEqual([
      { email: to },
    ]);
  });
});
