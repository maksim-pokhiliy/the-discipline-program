import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith, SENT } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createOrderStand,
  createOrderStandWithoutPassword,
  newEmail,
  type OrderStand,
  setPassword,
} from "../../test/order-fixtures";
import {
  buyAsAthlete,
  LINK_IN_LETTER,
  openOrder,
  payPage,
  sendLetters,
} from "../../test/order-flows";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { createRenewingSubscription } from "../../test/renewal-fixtures";
import { createProductOnSale } from "../../test/storefront-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const ACCESS =
  "Your access lasts until 7 April 2027. It renews by itself, and the next charge is on 7 April 2027.";
const CONDITION =
  "If your account still has no password on 7 April 2027, the subscription will not renew.";
const PROFILE_BUTTON = "Open your profile";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const replaceLinkByCoach = async ({ buyer, clock }: OrderStand): Promise<void> => {
  const coach = await createInvitingCoach(ids);

  await iamInviteTokenApi.issue({
    userId: buyer.id,
    createdByAdminId: coach.id,
    now: clock.now(),
  });
};

const sendOne = async (stand: OrderStand): Promise<string> => {
  const [letter, ...others] = await sendLetters(stand, createFakeEmail());

  expect(others).toEqual([]);

  return letter?.email.text ?? "";
};

describe("a payment letter whose link was replaced", () => {
  it("tells an account without a password what the renewal waits for", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand, { autoRenew: true });
    await replaceLinkByCoach(stand);

    const text = await sendOne(stand);

    expect(text).toContain(CONDITION);
    expect(text.indexOf(CONDITION)).toBeGreaterThan(text.indexOf(ACCESS));
    expect(text).toContain(ACCESS);
    expect(text).toContain(PROFILE_BUTTON);
    expect(text).not.toMatch(LINK_IN_LETTER);
  });

  it("tells it in both letters of a new buyer whose two orders one run records", async () => {
    const stand = await createOrderStand(ids);
    const other = { ...stand, onSale: await createProductOnSale(ids) };
    const mail = createFakeEmail();
    const terms = { email: newEmail(), autoRenew: true };
    const orders = [await openOrder(stand, terms), await openOrder(other, terms)];

    orders.forEach((order) => payPage(stand, order));
    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand, mail);

    const texts = mail.sent.map(({ email }) => email.text);

    expect(texts).toHaveLength(2);
    expect(texts.filter((text) => LINK_IN_LETTER.test(text))).toHaveLength(1);
    expect(texts.filter((text) => text.includes(CONDITION))).toHaveLength(2);
  });

  it("tells it at the second try when a coach repeated the invitation after the first", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const mail = createFakeEmail();

    await buyAsAthlete(stand, { autoRenew: true });
    mail.answerNext(failedWith(500, "internal_server_error"), SENT);
    await sendLetters(stand, mail);
    await replaceLinkByCoach(stand);
    stand.clock.advance(MS_PER_HOUR);

    const [repeated] = await sendLetters(stand, mail);

    expect(mail.sent[0]?.email.text).toMatch(LINK_IN_LETTER);
    expect(repeated?.email.text).not.toMatch(LINK_IN_LETTER);
    expect(repeated?.email.text).toContain(CONDITION);
  });
});

describe("a payment letter without a link that has nothing to wait for", () => {
  it("says nothing of a password to an account that has one", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await setPassword(stand.buyer.id);
    await buyAsAthlete(stand, { autoRenew: true });

    const text = await sendOne(stand);

    expect(text).toContain(ACCESS);
    expect(text).not.toContain("no password");
  });

  it("says nothing of a renewal to a cancelled subscription", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await createRenewingSubscription(stand);
    await cleanupRaw.subscription.updateMany({
      where: { userId: stand.buyer.id },
      data: { status: "CANCELED", canceledAt: PURCHASE_NOW, autoRenew: false },
    });
    await buyAsAthlete(stand);
    await replaceLinkByCoach(stand);

    const text = await sendOne(stand);

    expect(text).toContain("Your subscription stays cancelled");
    expect(text).not.toContain("no password");
  });

  it("says nothing of a renewal when there is none", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand, { autoRenew: false });
    await replaceLinkByCoach(stand);

    const text = await sendOne(stand);

    expect(text).toContain("It does not renew by itself.");
    expect(text).not.toContain("no password");
  });
});
