import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  closeSiteLanguages,
  openSiteLanguage,
  setLanguage,
  translateProgram,
  UKRAINIAN_TITLE,
} from "../../test/buyer-language-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  createOrderStandWithoutPassword,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsAthlete, sendLetters } from "../../test/order-flows";
import { createOwedEmail, sendList } from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";

const SERVER_ERROR = failedWith(500, "internal_server_error");

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
  await closeSiteLanguages();
});

const changeTranslation =
  (data: { title?: string; isActive?: boolean }) =>
  ({ onSale }: OrderStand): Promise<unknown> =>
    cleanupRaw.productTranslation.updateMany({ where: { productId: onSale.product.id }, data });

const CHANGES: [name: string, change: (stand: OrderStand) => Promise<unknown>][] = [
  ["the language of the account", ({ buyer }) => setLanguage(buyer.id, "en")],
  [
    "the English title",
    ({ onSale }) =>
      cleanupRaw.product.update({ where: { id: onSale.product.id }, data: { title: "Another" } }),
  ],
  ["the title of the translation", changeTranslation({ title: "Інша назва" })],
  ["the translation, which is hidden", changeTranslation({ isActive: false })],
  [
    "the language on the site, which is switched off",
    () => cleanupRaw.marketingLocale.update({ where: { code: "uk" }, data: { isEnabled: false } }),
  ],
];

const sendTwice = async (stand: OrderStand, change: (stand: OrderStand) => Promise<unknown>) => {
  const mail = createFakeEmail();

  mail.answerNext(SERVER_ERROR);
  await sendLetters(stand, mail);
  await change(stand);
  stand.clock.advance(MS_PER_HOUR);
  await sendLetters(stand, mail);

  return mail.sent;
};

describe("a letter whose first try failed", () => {
  it.each(CHANGES)("is repeated word for word after a change of %s", async (_name, change) => {
    const stand = await createOrderStand(ids);

    await openSiteLanguage();
    await translateProgram(stand);
    await setLanguage(stand.buyer.id, "uk");
    await buyAsAthlete(stand);

    const [first, second, ...others] = await sendTwice(stand, change);

    expect(first?.email.subject).toBe(`Оплату отримано: ${UKRAINIAN_TITLE}`);
    expect(second).toEqual(first);
    expect(others).toEqual([]);
  });

  it("is repeated word for word with its link to set the password", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await openSiteLanguage();
    await translateProgram(stand);
    await setLanguage(stand.buyer.id, "uk");
    await buyAsAthlete(stand);

    const [first, second] = await sendTwice(stand, ({ buyer }) => setLanguage(buyer.id, "en"));

    expect(first?.email.subject).toBe(`Оплату отримано: ${UKRAINIAN_TITLE}`);
    expect(second).toEqual(first);
  });
});

describe("a letter owed by the code of before", () => {
  it("goes out in English with its own title, whatever the account's language is now", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE", { facts: { productTitle: "Old title" } });
    const mail = createFakeEmail();

    expect(owed.email.locale).toBeNull();
    await openSiteLanguage();
    await translateProgram(owed);
    await setLanguage(owed.buyer.id, "uk");
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(mail.sent).toMatchObject([{ email: { subject: "Payment received: Old title" } }]);
    expect(mail.sent[0]?.email.html).toMatch(/<html[^>]* lang="en"/);
    expect(mail.sent[0]?.email.text).toContain(
      "We received your payment of 1,200 UAH for Old title.",
    );
    expect(`${mail.sent[0]?.email.html}`).not.toMatch(/\p{Script=Cyrillic}/u);
  });
});
