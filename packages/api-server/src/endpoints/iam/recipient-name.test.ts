import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { createBillingFixtureIds, PASSWORD_HASH } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import {
  createAdmin,
  inviteByCoach,
  type OpenedAccount,
  openAccountByOrder,
  TYPED_NAME,
} from "../../test/named-accounts";
import {
  cleanupOrderFixtures,
  createLink,
  createOrderStand,
  newEmail,
  readAccount,
} from "../../test/order-fixtures";
import { buyAsStranger } from "../../test/order-flows";
import { hasPassword, openPasswordDoor } from "../../test/password-doors";

import { iamInviteTokenApi } from "./invite-token";
import { recipientNameOf } from "./recipient-name";
import { iamUserAdminApi } from "./users-admin";

const CORRECTED_NAME = "Corrected By Admin";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const nameShownBy = async (userId: string): Promise<string | null> => {
  const { plainToken } = await createLink(userId, { createdAt: new Date() });

  return (await iamInviteTokenApi.validate(plainToken)).recipientName;
};

describe("the name that a letter and a page may print", () => {
  it.each([
    ["is withheld while a purchase's account has no password", null, true, null],
    ["is given once a purchase's account has one", PASSWORD_HASH, true, TYPED_NAME],
    ["is given for an account that no purchase opened", null, false, TYPED_NAME],
    ["is given for such an account with a password", PASSWORD_HASH, false, TYPED_NAME],
  ])("%s", (_name, password, isNameFromPurchase, expected) => {
    expect(recipientNameOf({ name: TYPED_NAME, password, isNameFromPurchase })).toBe(expected);
  });

  it("is nothing where the account has none", () => {
    expect(recipientNameOf({ name: null, password: null, isNameFromPurchase: false })).toBeNull();
  });
});

type Later = [name: string, go: (opened: OpenedAccount) => Promise<unknown>];

const correctName = async ({ account }: OpenedAccount): Promise<void> => {
  const admin = await createAdmin(ids);

  await iamUserAdminApi.updateUser(admin.id, account.id, { name: CORRECTED_NAME });
};

const LATER: Later[] = [
  ["it was opened", async () => undefined],
  ["an admin corrected the name", correctName],
  [
    "a second purchase for the same address",
    ({ stand, account }) =>
      buyAsStranger(stand, { email: account.email, name: "Another Typed Name" }),
  ],
  [
    "the address was repaired",
    async ({ stand, secret }) =>
      expect(await stand.orders.fixEmail({ secret, email: newEmail() })).toMatchObject({
        outcome: "FIXED",
      }),
  ],
];

describe("an account that a purchase opened", () => {
  it.each(LATER)("shows no name on its invitation after %s", async (_name, go) => {
    const opened = await openAccountByOrder(ids);

    await go(opened);

    expect(await nameShownBy(opened.account.id)).toBeNull();
  });

  it("keeps the mark of its name when the password is set", async () => {
    const { account } = await openAccountByOrder(ids);
    const setPassword = await openPasswordDoor("an invitation", account.id);

    await setPassword();

    expect(await readAccount(account.email)).toMatchObject({ isNameFromPurchase: true });
    expect(await hasPassword(account.id)).toBe(true);
  });
});

describe("an account that no purchase opened", () => {
  it("shows its name on its invitation, also after a purchase without a password", async () => {
    const stand = await createOrderStand(ids);
    const { id, email } = await inviteByCoach(ids);

    await buyAsStranger(stand, { email, name: "Another Typed Name" });

    expect(await nameShownBy(id)).toBe(TYPED_NAME);
    expect(await readAccount(email)).toMatchObject({ id, isNameFromPurchase: false });
  });
});

describe("the mark of a name that came from a purchase", () => {
  it("is not told to anybody who reads the account", async () => {
    const admin = await createAdmin(ids);
    const { account } = await openAccountByOrder(ids);
    const { plainToken } = await createLink(account.id, { createdAt: new Date() });
    const answers = [
      await iamInviteTokenApi.validate(plainToken),
      await iamUserAdminApi.getAll(),
      await iamUserAdminApi.updateUser(admin.id, account.id, { role: UserRole.ATHLETE }),
    ];

    expect(textOf(answers)).toContain(account.id);
    expect(textOf(answers)).not.toContain("isNameFromPurchase");
  });
});
