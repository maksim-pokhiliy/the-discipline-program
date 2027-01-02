import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listLinksOf,
  listLiveLinksOf,
  newEmail,
  type OrderStand,
  readAccount,
} from "../../test/order-fixtures";
import { buyAsStranger, linkIn, sendLetters } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR } from "../../test/purchase-stand";
import { iamInviteTokenApi } from "../iam/invite-token";

const PASSWORD = "valid-password-with-enough-length";
const GONE = { kind: "refused", statusCode: 410, code: "GONE" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const receiveToken = async (stand: OrderStand): Promise<string> => {
  const [letter] = await sendLetters(stand, createFakeEmail());

  return linkIn({ text: letter?.email.text ?? "" });
};

const buyWithTwoLetters = async () => {
  const stand = await createOrderStand(ids);
  const paid = await buyAsStranger(stand);
  const first = await receiveToken(stand);

  await stand.orders.sendLetter(paid.secret);

  return { stand, ...paid, wrongTokens: [first, await receiveToken(stand)] };
};

const moveAfterTwoLetters = async () => {
  const bought = await buyWithTwoLetters();
  const { stand, secret } = bought;
  const right = newEmail();

  await stand.orders.fixEmail({ secret, email: right });

  return { ...bought, right, newToken: await receiveToken(stand) };
};

describe("the links that a wrong address had got, once the account has moved", () => {
  it("offer no new letter", async () => {
    const { wrongTokens } = await moveAfterTwoLetters();

    for (const wrongToken of wrongTokens) {
      expect(await iamInviteTokenApi.canAskForLetter(wrongToken)).toBe(false);
    }
  });

  it("bring no letter, as unknown ones, and leave the buyer's own link alive", async () => {
    const { stand, account, right, wrongTokens, newToken } = await moveAfterTwoLetters();

    stand.clock.advance(MS_PER_DAY + MS_PER_HOUR);

    const links = await listLinksOf(account.id);
    const letters = await listEmailsOf(account.id);
    const ofUnknown = await outcomeOf(stand.orders.sendLetterByLink("an-unknown-token"));

    for (const wrongToken of wrongTokens) {
      const outcome = await outcomeOf(stand.orders.sendLetterByLink(wrongToken));

      expect(outcome).toMatchObject(GONE);
      expect(outcome).toEqual(ofUnknown);
    }

    expect(await listLinksOf(account.id)).toEqual(links);
    expect(await listEmailsOf(account.id)).toEqual(letters);
    await expect(iamInviteTokenApi.validate(newToken)).resolves.toMatchObject({ email: right });
  });

  it("set no password, and the link of the new letter does", async () => {
    const { right, wrongTokens, newToken } = await moveAfterTwoLetters();

    for (const wrongToken of wrongTokens) {
      await expect(iamInviteTokenApi.validate(wrongToken)).rejects.toMatchObject({
        statusCode: 410,
      });
      await expect(
        iamInviteTokenApi.consume(wrongToken, { password: PASSWORD }),
      ).rejects.toMatchObject({ statusCode: 410 });
    }

    expect(await readAccount(right)).toMatchObject({ password: null });
    expect(await iamInviteTokenApi.consume(newToken, { password: PASSWORD })).toMatchObject({
      email: right,
    });
    expect((await readAccount(right)).password).not.toBeNull();
  });

  it("still count among the three of the day", async () => {
    const { stand, secret, account } = await moveAfterTwoLetters();

    expect(await outcomeOf(stand.orders.sendLetter(secret))).toMatchObject({
      kind: "refused",
      statusCode: 429,
      code: "TOO_MANY_REQUESTS",
    });
    expect(await listLinksOf(account.id)).toHaveLength(3);
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
  });
});

describe("the links of an address that was right after all", () => {
  it("still offer a new letter when the present address is given and nothing moves", async () => {
    const { stand, secret, email, wrongTokens } = await buyWithTwoLetters();

    expect(await stand.orders.fixEmail({ secret, email })).toEqual({ outcome: "FIXED", email });

    for (const deadToken of wrongTokens) {
      expect(await iamInviteTokenApi.canAskForLetter(deadToken)).toBe(true);
    }
  });
});
