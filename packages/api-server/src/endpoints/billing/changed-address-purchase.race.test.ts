import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds, createTrackedWebhookEvent } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createWithoutPassword,
  pictureOf,
  readUser,
  TAKEN,
} from "../../test/changed-address";
import { holdTransaction } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { holdLinksOf, holdPerson, raceBehind } from "../../test/lock-queue";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listLiveLinksOf,
  newEmail,
  readAccount,
  readOrder,
} from "../../test/order-fixtures";
import {
  buyAsStranger,
  LINK_IN_LETTER,
  openOrder,
  payPage,
  sendLetters,
  tellOrder,
} from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const RECORDED = { kind: "answered", answer: undefined };
const WRITE_TO_US = { kind: "answered", answer: { outcome: "WRITE_TO_US" } };

const fixedTo = (email: string) => ({ kind: "answered", answer: { outcome: "FIXED", email } });

const ids = createBillingFixtureIds();

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const errorLines = () => logged.lines.filter(({ level }) => level === "error");

const payForNewcomer = async () => {
  const stand = await createOrderStand(ids);
  const opened = await openOrder(stand);

  payPage(stand, opened);

  return {
    stand,
    opened,
    admin: await createAdminOf(ids),
    person: await createWithoutPassword(ids),
  };
};

describe("a change of the address beside a purchase for the new address", () => {
  it("is 409 at the field when the purchase was there first", async () => {
    const { stand, opened, admin, person } = await payForNewcomer();
    const before = await pictureOf(person.id);
    const { id: eventId } = await createTrackedWebhookEvent(ids, { orderId: opened.order.id });
    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`SELECT 1 FROM app_billing_webhook_events WHERE id = ${eventId} FOR UPDATE`,
    );
    const [recorded, changed] = await raceBehind(held, [
      () => tellOrder(stand, opened),
      () => changeUser(admin.id, person.id, { email: opened.email }),
    ]);

    expect({ changed, recorded }).toMatchObject({ changed: TAKEN, recorded: RECORDED });
    expect(await pictureOf(person.id)).toEqual(before);

    const newcomer = await readAccount(opened.email);

    expect(newcomer.id).not.toBe(person.id);
    expect(
      await cleanupRaw.purchase.findUniqueOrThrow({ where: { id: opened.order.id } }),
    ).toMatchObject({ userId: newcomer.id, stage: "PAID" });
    expect(mail.take()).toEqual([]);
    expect(errorLines()).toEqual([]);
  });

  it("takes the purchase to the moved account when the change was there first", async () => {
    const { stand, opened, admin, person } = await payForNewcomer();
    const held = await holdPerson(admin.id);
    const [changed, recorded] = await raceBehind(held, [
      () => changeUser(admin.id, person.id, { email: opened.email }),
      () => tellOrder(stand, opened),
    ]);

    expect({ changed, recorded }).toMatchObject({
      changed: changedTo(opened.email),
      recorded: RECORDED,
    });
    expect((await readAccount(opened.email)).id).toBe(person.id);
    expect(
      await cleanupRaw.purchase.findUniqueOrThrow({ where: { id: opened.order.id } }),
    ).toMatchObject({ userId: person.id, stage: "PAID" });
    expect(errorLines()).toEqual([]);
  });
});

const buyWithWrongAddress = async () => {
  const stand = await createOrderStand(ids);
  const bought = await buyAsStranger(stand);

  return { ...bought, stand, admin: await createAdminOf(ids), to: newEmail() };
};

type Bought = Awaited<ReturnType<typeof buyWithWrongAddress>>;

const change = ({ admin, account, to }: Bought) => changeUser(admin.id, account.id, { email: to });

const letterTexts = async ({ stand }: Bought) =>
  (await sendLetters(stand, createFakeEmail())).map(({ to, email }) => ({
    to: to.email,
    hasLink: LINK_IN_LETTER.test(email.text),
  }));

describe("a change of the address beside the buyer's own repair", () => {
  it("moves the account on when the repair was there first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, admin, order, secret, to } = bought;
    const repaired = newEmail();
    const [fixed, changed] = await raceBehind(await holdLinksOf(account.id), [
      () => stand.orders.fixEmail({ secret, email: repaired }),
      () => change(bought),
    ]);

    expect({ changed, fixed }).toMatchObject({ changed: changedTo(to), fixed: fixedTo(repaired) });
    expect(await readUser(account.id)).toMatchObject({ email: to });
    expect(await readOrder(order.id)).toMatchObject({ email: repaired });
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: admin.id }]);
    expect(mail.takeOne().to).toEqual({ email: to });
    expect(await letterTexts(bought)).toEqual([{ to, hasLink: false }]);
  });

  it("leaves the repair WRITE_TO_US when the change was there first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, admin, email, order, secret, to } = bought;
    const owedBefore = await listEmailsOf(account.id);
    const [changed, fixed] = await raceBehind(await holdLinksOf(account.id), [
      () => change(bought),
      () => stand.orders.fixEmail({ secret, email: newEmail() }),
    ]);

    expect({ changed, fixed }).toMatchObject({ changed: changedTo(to), fixed: WRITE_TO_US });
    expect(await readUser(account.id)).toMatchObject({ email: to });
    expect(await readOrder(order.id)).toMatchObject({ email });
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: admin.id }]);
    expect(await listEmailsOf(account.id)).toEqual(owedBefore);
  });
});

describe("a change of the address beside the buyer's letter again", () => {
  it("answers FIXED for the address of before when that was asked first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, admin, email, secret, to } = bought;
    const [fixed, changed] = await raceBehind(await holdLinksOf(account.id), [
      () => stand.orders.fixEmail({ secret, email }),
      () => change(bought),
    ]);

    expect({ changed, fixed }).toMatchObject({ changed: changedTo(to), fixed: fixedTo(email) });
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: admin.id }]);
    expect(await letterTexts(bought)).toEqual([{ to, hasLink: false }]);
  });

  it("answers WRITE_TO_US for the address of before when the change was first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, admin, email, secret, to } = bought;
    const owedBefore = await listEmailsOf(account.id);
    const [changed, fixed] = await raceBehind(await holdLinksOf(account.id), [
      () => change(bought),
      () => stand.orders.fixEmail({ secret, email }),
    ]);

    expect({ changed, fixed }).toMatchObject({ changed: changedTo(to), fixed: WRITE_TO_US });
    expect(await listEmailsOf(account.id)).toEqual(owedBefore);
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: admin.id }]);
  });

  it("goes to the present address without its dead link when the letter was asked first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, admin, secret, to } = bought;
    const [asked, changed] = await raceBehind(await holdLinksOf(account.id), [
      () => stand.orders.sendLetter(secret),
      () => change(bought),
    ]);

    expect({ changed, asked }).toMatchObject({
      changed: changedTo(to),
      asked: { kind: "answered", answer: { outcome: "SENT" } },
    });
    expect(await letterTexts(bought)).toEqual([{ to, hasLink: false }]);
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: admin.id }]);
  });

  it("replaces the admin's link by its own when the change was first", async () => {
    const bought = await buyWithWrongAddress();
    const { stand, account, secret, to } = bought;
    const [changed, asked] = await raceBehind(await holdLinksOf(account.id), [
      () => change(bought),
      () => stand.orders.sendLetter(secret),
    ]);

    expect({ changed, asked }).toMatchObject({
      changed: changedTo(to),
      asked: { kind: "answered", answer: { outcome: "SENT" } },
    });
    expect(await letterTexts(bought)).toEqual([{ to, hasLink: true }]);
    expect(await listLiveLinksOf(account.id)).toMatchObject([{ createdByAdminId: null }]);
  });
});
