import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { readRow } from "../../test/billing-run-fixtures";
import { changeUser, createAdminOf, tokenInLetter } from "../../test/changed-address";
import { createFakeEmail, type EmailAnswer, failedWith } from "../../test/fake-email";
import {
  cleanupOrderFixtures,
  createOrderStand,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsStranger, linkIn, sendLetters } from "../../test/order-flows";
import {
  atInstant,
  createNewcomer,
  listReminders,
  oweReminder,
  receiveReminder,
  REMINDED_AT,
} from "../../test/password-reminder-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { mail } from "../../test/scripted-mail";
import { NOTICE_MS } from "../../test/upcoming-end-fixtures";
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

const expectLinkOf = async (email: string, plainToken: string, now: Date): Promise<void> => {
  expect(await atInstant(now, () => iamInviteTokenApi.validate(plainToken))).toMatchObject({
    email,
  });
};

const expectNothingBehind = async (plainToken: string, now: Date): Promise<void> => {
  await expect(atInstant(now, () => iamInviteTokenApi.validate(plainToken))).rejects.toMatchObject({
    statusCode: 410,
    code: "GONE",
  });
  expect(await atInstant(now, () => iamInviteTokenApi.canAskForLetter(plainToken))).toBe(false);
};

type Bought = { stand: OrderStand; account: User; secret: string; orderId: string; at: Date };

const buyWithRenewal = async (): Promise<Bought> => {
  const stand = await createOrderStand(ids);
  const { account, secret, order } = await buyAsStranger(stand, { autoRenew: true });

  await sendLetters(stand, createFakeEmail());

  const { currentPeriodEnd } = await readRow({ ...stand, buyer: account });

  return { stand, account, secret, orderId: order.id, at: after(currentPeriodEnd, -NOTICE_MS) };
};

const repair = async ({ stand, secret, orderId }: Bought) => {
  const right = newEmail();

  expect(await stand.orders.fixEmail({ secret, email: right })).toEqual({
    outcome: "FIXED",
    email: right,
  });

  const letters = await sendLetters(stand, createFakeEmail());

  expect(letters).toMatchObject([
    { to: { email: right }, idempotencyKey: expect.stringContaining(`active:${orderId}:again:`) },
  ]);
  await expectLinkOf(right, linkIn({ text: letters[0]?.email.text ?? "" }), stand.clock.now());
};

describe("a wrong address that the buyer repairs himself", () => {
  it("before the reminder left: it lapses, and the new mailbox gets the letter with a link", async () => {
    const bought = await buyWithRenewal();

    await oweReminder(bought.stand, bought.at);
    await repair(bought);

    expect(await listReminders(bought.account.id)).toMatchObject([{ outcome: "LAPSED" }]);
  });

  it("after the reminder left: its link is dead and offers nothing", async () => {
    const bought = await buyWithRenewal();
    const { stand, account, at } = bought;
    const wrongToken = await receiveReminder({ ...stand, buyer: account }, at);

    await repair(bought);
    await expectNothingBehind(wrongToken, stand.clock.now());
  });
});

const changeAddressOf = async ({ buyer, clock }: PurchaseStand): Promise<string> => {
  const to = newEmail();
  const { id: adminId } = await createAdminOf(ids);

  await atInstant(clock.now(), () => changeUser(adminId, buyer.id, { email: to }));

  const letter = mail.takeOne();

  expect(letter.address).toBe(to);
  await expectLinkOf(to, tokenInLetter(letter), clock.now());

  return to;
};

describe("an address that an admin changes", () => {
  it.each<[name: string, answers: EmailAnswer[]]>([
    ["before the first try", []],
    ["after a first try without an answer", [failedWith(null, "timeout")]],
  ])("lapses the reminder %s, and his own letter goes out", async (_name, answers) => {
    const { stand } = await createNewcomer(ids);
    const owed = createFakeEmail();

    await oweReminder(stand);

    if (answers.length > 0) {
      owed.answerNext(...answers);
      await sendLetters(stand, owed);
    }

    await changeAddressOf(stand);
    stand.clock.advance(MS_PER_HOUR);
    await sendLetters(stand, owed);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
    expect(owed.sent.map(({ to }) => to.email)).toEqual(answers.map(() => stand.buyer.email));
  });

  it("leaves nothing behind the link of a reminder that was sent", async () => {
    const { stand } = await createNewcomer(ids);
    const oldToken = await receiveReminder(stand);

    await changeAddressOf(stand);
    await expectNothingBehind(oldToken, REMINDED_AT);
  });

  it("gets the reminder when it was changed before, with a link that works", async () => {
    const { stand } = await createNewcomer(ids);
    const owed = createFakeEmail();
    const to = await changeAddressOf(stand);
    const plainToken = await receiveReminder(stand, REMINDED_AT, owed);

    expect(owed.sent.map((letter) => letter.to)).toEqual([{ email: to }]);
    await expectLinkOf(to, plainToken, REMINDED_AT);
  });
});
