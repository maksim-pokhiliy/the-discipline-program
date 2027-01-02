import { type Role } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { fixOrderEmailRequestSchema } from "@repo/contracts/billing/purchase";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlot,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createInvitingCoach,
  createLink,
  createOrderStand,
  createResetLink,
  deleteAccount,
  findAccount,
  listLiveLinksOf,
  listLiveResetLinksOf,
  newEmail,
  type OrderStand,
  readAccount,
  readOrder,
  setPassword,
  takePicture,
  useUpLetters,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  linkIn,
  openOrder,
  type PaidOrder,
  payOrder,
  sendLetters,
  tellOrder,
} from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { createTestPurchase } from "../../test/storefront-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const UNKNOWN_SECRET = "a".repeat(43);
const LONG_AGO = new Date("2020-01-01T00:00:00.000Z");
const WRITE_TO_US = { outcome: "WRITE_TO_US" };

const ids = createBillingFixtureIds();

let slot: HeadCoachSlot | undefined;

beforeAll(async () => {
  slot = await takeHeadCoachSlot();
});

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

afterAll(async () => {
  if (slot !== undefined) {
    await releaseHeadCoachSlot(slot);
  }
});

describe("a wrong address fixed by the secret of the order that opened the account", () => {
  it("moves the account and the order to the new address", async () => {
    const stand = await createOrderStand(ids);
    const { secret, order, account, email: wrong } = await buyAsStranger(stand);
    const right = newEmail();

    expect(await stand.orders.fixEmail({ secret, email: right })).toEqual({
      outcome: "FIXED",
      email: right,
    });
    expect(await readAccount(right)).toMatchObject({ id: account.id, name: account.name });
    expect(await findAccount(wrong)).toBeNull();
    expect(await readOrder(order.id)).toMatchObject({ email: right, stage: "PAID" });
    expect(await stand.orders.readStatus(secret)).toMatchObject({
      state: "RECEIVED",
      account: { hasPassword: false, email: right },
    });
  });

  it("kills every link that was sent to the wrong one", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account } = await buyAsStranger(stand);
    const [letter] = await sendLetters(stand, createFakeEmail());
    const wrongToken = linkIn({ text: letter?.email.text ?? "" });

    await createResetLink(account.id, stand.clock.now());
    await stand.orders.fixEmail({ secret, email: newEmail() });

    await expect(iamInviteTokenApi.validate(wrongToken)).rejects.toMatchObject({
      statusCode: 410,
    });
    expect(await listLiveResetLinksOf(account.id)).toEqual([]);
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
  });

  it("sends one letter with a new link to the new one, and nothing that waited for the wrong one", async () => {
    const stand = await createOrderStand(ids);
    const { secret, order } = await buyAsStranger(stand);
    const right = newEmail();

    await stand.orders.fixEmail({ secret, email: right });

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters).toMatchObject([
      {
        to: { email: right },
        idempotencyKey: expect.stringContaining(`active:${order.id}:again:`),
      },
    ]);
    await expect(
      iamInviteTokenApi.validate(linkIn({ text: letters[0]?.email.text ?? "" })),
    ).resolves.toMatchObject({ email: right });
  });

  it("leaves the wrong one free for its owner, who buys and gets an account of his own", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, email: wrong } = await buyAsStranger(stand);

    await stand.orders.fixEmail({ secret, email: newEmail() });

    const ofOwner = await buyAsStranger(stand, { email: wrong });

    expect(ofOwner.account.id).not.toBe(account.id);
    expect(await readOrder(ofOwner.order.id)).toMatchObject({ isAccountOpened: true });
  });
});

describe("the present address given as the new one", () => {
  it("only sends the letter again, in any letter case", async () => {
    const stand = await createOrderStand(ids);
    const { secret, email, account, order } = await buyAsStranger(stand);

    await sendLetters(stand, createFakeEmail());

    const request = fixOrderEmailRequestSchema.parse({ secret, email: ` ${email.toUpperCase()} ` });

    expect(await stand.orders.fixEmail(request)).toEqual({ outcome: "FIXED", email });
    expect(await sendLetters(stand, createFakeEmail())).toMatchObject([
      { to: { email }, idempotencyKey: expect.stringContaining(`active:${order.id}:again:`) },
    ]);
    expect(await readAccount(email)).toMatchObject({ id: account.id });
  });
});

type Spoiled = [name: string, spoil: (stand: OrderStand, paid: PaidOrder) => Promise<unknown>];

const withPurchase =
  (data: Parameters<typeof createTestPurchase>[3]): Spoiled[1] =>
  ({ onSale, clock }, { account }) =>
    createTestPurchase(account.id, onSale, clock.now(), data);

const withPersonsLink =
  (options: { consumedAt?: Date; createdAt?: Date }, role: Role = "COACH"): Spoiled[1] =>
  async ({ clock }, { account }) => {
    const issuer =
      role === "COACH" ? await createInvitingCoach(ids) : await createHolder(ids, { role });

    await createLink(account.id, {
      createdAt: clock.now(),
      createdByAdminId: issuer.id,
      ...options,
    });
  };

const SPOILED: Spoiled[] = [
  [
    "the account has become a coach's",
    (_stand, { account }) =>
      cleanupRaw.user.update({ where: { id: account.id }, data: { role: "COACH" } }),
  ],
  ["there is another paid purchase", withPurchase({ stage: "PAID" })],
  ["there is another open purchase", withPurchase({ stage: "OPEN" })],
  ["there is another closed purchase", withPurchase({ stage: "CLOSED" })],
  ["there is a renewal", withPurchase({ stage: "CLOSED", kind: "RENEWAL" })],
  ["a coach has issued a link that is live", withPersonsLink({})],
  ["a coach has issued a link that is dead", withPersonsLink({ consumedAt: LONG_AGO })],
  ["an admin has issued a link", withPersonsLink({ createdAt: LONG_AGO }, "ADMIN")],
  [
    "the payment was returned in full",
    async (stand, paid) => {
      refundInvoice(paid.invoice, stand.clock.now());
      await tellOrder(stand, paid);
    },
  ],
];

describe("an address that may not be fixed any more", () => {
  it.each(SPOILED)("is refused and nothing is written when %s", async (_name, spoil) => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand);

    await spoil(stand, paid);

    const before = await takePicture(paid.account.id, paid.order.id);

    expect(await stand.orders.fixEmail({ secret: paid.secret, email: newEmail() })).toEqual(
      WRITE_TO_US,
    );
    expect(await takePicture(paid.account.id, paid.order.id)).toEqual(before);
  });

  it("is refused and nothing is written when the order did not open the account", async () => {
    const stand = await createOrderStand(ids);
    const invited = await createAccount(ids);
    const opened = await openOrder(stand, { email: invited.email });

    await payOrder(stand, opened);

    const before = await takePicture(invited.id, opened.order.id);

    expect(await stand.orders.fixEmail({ secret: opened.secret, email: newEmail() })).toEqual(
      WRITE_TO_US,
    );
    expect(await takePicture(invited.id, opened.order.id)).toEqual(before);
  });

  it("is refused and nothing is written when the password is set, and the answer says so", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);

    await setPassword(account.id);

    const before = await takePicture(account.id, order.id);

    expect(await stand.orders.fixEmail({ secret, email: newEmail() })).toEqual({
      outcome: "PASSWORD_SET",
    });
    expect(await takePicture(account.id, order.id)).toEqual(before);
  });

  it("answers for a deleted account as for an unknown secret, and writes nothing", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);

    ids.buyerIds.push(account.id);
    await deleteAccount(account, stand.clock.now());

    const before = await takePicture(account.id, order.id);
    const outcome = await outcomeOf(stand.orders.fixEmail({ secret, email: newEmail() }));

    expect(outcome).toMatchObject({ kind: "refused", statusCode: 404, code: "NOT_FOUND" });
    expect(outcome).toEqual(
      await outcomeOf(stand.orders.fixEmail({ secret: UNKNOWN_SECRET, email: newEmail() })),
    );
    expect(await takePicture(account.id, order.id)).toEqual(before);
  });

  it("is refused for an order that is not paid", async () => {
    const stand = await createOrderStand(ids);
    const opened = await openOrder(stand);

    expect(await stand.orders.fixEmail({ secret: opened.secret, email: newEmail() })).toEqual(
      WRITE_TO_US,
    );
    expect(await readOrder(opened.order.id)).toEqual(opened.order);
  });
});

type Owner = [name: string, create: () => ReturnType<typeof createAccount>];

const ROLES: Role[] = ["ATHLETE", "COACH", "HEAD_COACH", "ADMIN"];
const OWNERS: Owner[] = [
  ...ROLES.flatMap((role): Owner[] => [
    [`${role} with a password`, () => createHolder(ids, { role })],
    [`${role} without a password`, () => createAccount(ids, { role })],
  ]),
  ["a deleted account that still holds it", () => createAccount(ids, { deletedAt: LONG_AGO })],
];

describe("a new address that belongs to somebody", () => {
  it.each(OWNERS)("is refused and nothing is written: %s", async (_name, create) => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);
    const owner = await create();
    const before = await takePicture(account.id, order.id);

    expect(await stand.orders.fixEmail({ secret, email: owner.email })).toEqual(WRITE_TO_US);
    expect(await takePicture(account.id, order.id)).toEqual(before);
    expect(await findAccount(owner.email)).toEqual(owner);
  });
});

describe("the limit of letters", () => {
  it("refuses the repair with 429 after three letters in 24 hours and changes nothing", async () => {
    const stand = await createOrderStand(ids);
    const { secret, account, order } = await buyAsStranger(stand);

    await cleanupRaw.userInviteToken.deleteMany({ where: { userId: account.id } });
    await useUpLetters(account.id, after(stand.clock.now(), MS_PER_HOUR));

    const before = await takePicture(account.id, order.id);

    expect(await outcomeOf(stand.orders.fixEmail({ secret, email: newEmail() }))).toMatchObject({
      kind: "refused",
      statusCode: 429,
      code: "TOO_MANY_REQUESTS",
    });
    expect(await takePicture(account.id, order.id)).toEqual(before);
    expect(await listEmailsOf(account.id)).toHaveLength(1);
  });
});
