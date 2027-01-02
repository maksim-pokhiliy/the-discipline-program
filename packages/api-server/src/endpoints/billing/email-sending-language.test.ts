import { type BillingEmailKind } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { setLanguage } from "../../test/buyer-language-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { cleanupOrderFixtures, createOrderStandWithoutPassword } from "../../test/order-fixtures";
import { buyAsAthlete, linkIn, sendLetters } from "../../test/order-flows";
import { createOwedEmail, sendList } from "../../test/owed-email-fixtures";
import { PURCHASE_NOW } from "../../test/purchase-stand";

const PROFILE = "http://localhost:3002/athlete/profile";
const PROGRAMS = "http://localhost:3001/storefront";
const INVITE = "http://localhost:3002/invite";
const TITLE = "Назва програми";
const HREF = /\bhref="([^"]*)"/g;
const NAMES = /The Discipline Program|THE DISCIPLINE PROGRAM|https?:\/\/\S+/g;
const ENGLISH = /[A-Za-z]{2,}/g;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const addressesIn = (html: string): string[] =>
  [...new Set([...html.matchAll(HREF)].map(([, href = ""]) => href))].sort();

const latinWordsIn = (text: string): string[] => text.replace(NAMES, "").match(ENGLISH) ?? [];

const sendOwed = async (kind: BillingEmailKind, locale: string) => {
  const owed = await createOwedEmail(ids, kind, {
    facts: { productTitle: TITLE },
    email: { locale },
  });
  const mail = createFakeEmail();

  await sendList(mail, createClock(PURCHASE_NOW));

  const [letter, ...others] = mail.sent;

  if (letter === undefined || others.length > 0) {
    throw new Error(`${mail.sent.length} letters left, not one`);
  }

  return { ...letter.email, buyer: owed.buyer };
};

const LETTERS: Record<BillingEmailKind, [subject: string, sentence: string, address: string]> = {
  ACTIVE: [
    "Оплату отримано: Назва програми",
    "Ми отримали оплату за «Назва програми»: 1\u00A0200\u00A0₴.",
    PROFILE,
  ],
  RENEWED: [
    "Підписку продовжено: Назва програми",
    "Ми списали з картки 1\u00A0200\u00A0₴ за «Назва програми».",
    PROFILE,
  ],
  CHARGE_FAILED: [
    "Оплата не пройшла: Назва програми",
    "Доступ лишається відкритим ще 48 годин, до 12 березня 2027, 14:00 за Києвом. Ми спробуємо списати з цієї картки ще раз після 11 березня 2027, 14:00 за Києвом.",
    PROFILE,
  ],
  LAST_DAY: [
    "Доступ скоро закриється: Назва програми",
    "Доступ закриється 12 березня 2027, 14:00 за Києвом. Самі ми більше не списуватимемо з цієї картки.",
    PROFILE,
  ],
  CLOSED: [
    "Доступ закрито: Назва програми",
    "Ми не отримали оплату за «Назва програми», тому доступ закрито.",
    PROFILE,
  ],
  CANCELED: [
    "Підписку скасовано: Назва програми",
    "Підписку на «Назва програми» скасовано. Списань більше не буде.",
    PROFILE,
  ],
  ENDS_SOON: [
    "Доступ закінчується 12 березня 2027: Назва програми",
    "Доступ до «Назва програми» закінчується 12 березня 2027. Автоматично доступ не продовжиться.",
    PROFILE,
  ],
  PROGRAM_CLOSED: [
    "Підписка не продовжиться: Назва програми",
    "Підписка на «Назва програми» не продовжиться, бо програма більше недоступна. Списань більше не буде.",
    PROFILE,
  ],
  NO_PASSWORD: [
    "Підписку не продовжено: Назва програми",
    "Підписка на «Назва програми» не продовжилася, бо на кінець оплаченого періоду в акаунті не було пароля. За новий період ми нічого не списали.",
    PROGRAMS,
  ],
  PASSWORD_REMINDER: [
    "Встанови пароль до 12 березня 2027: Назва програми",
    "Програму «Назва програми» оплачено до 12 березня 2027, 14:00 за Києвом. Якщо до 12 березня 2027 пароля не буде, підписка не продовжиться.",
    INVITE,
  ],
};

const KINDS = Object.entries(LETTERS) as [
  BillingEmailKind,
  [subject: string, sentence: string, address: string],
][];

describe("a letter fixed in Ukrainian", () => {
  it.each(KINDS)(
    "is Ukrainian whole and leads to a page in Ukrainian: %s",
    async (kind, [subject, sentence, address]) => {
      const { buyer, ...letter } = await sendOwed(kind, "uk");

      expect(letter.subject).toBe(subject);
      expect(letter.text).toContain(sentence);
      expect(letter.html).toMatch(/<html[^>]* lang="uk"/);
      expect(addressesIn(letter.html)).toEqual([
        `${address === INVITE ? `${INVITE}/${linkIn(letter)}` : address}?lang=uk`,
      ]);
      expect(latinWordsIn(letter.text)).toEqual([]);
      expect(`${letter.html}${letter.text}`).not.toContain(buyer.email);
    },
  );
});

describe("a letter fixed in English", () => {
  it.each<[BillingEmailKind, string]>([
    ["ACTIVE", PROFILE],
    ["NO_PASSWORD", PROGRAMS],
  ])("names the language in its addresses too: %s", async (kind, address) => {
    const { html } = await sendOwed(kind, "en");

    expect(addressesIn(html)).toEqual([`${address}?lang=en`]);
    expect(html).toMatch(/<html[^>]* lang="en"/);
  });
});

describe("a letter fixed in a language that the letters have no words for any more", () => {
  it("goes out in English", async () => {
    const { subject, html } = await sendOwed("RENEWED", "pl");

    expect(subject).toBe(`Renewed: ${TITLE}`);
    expect(html).toMatch(/<html[^>]* lang="en"/);
  });
});

describe("the letter with a link to set the password", () => {
  it.each(["uk", "en"])("leads to the page of the link in its language: %s", async (language) => {
    const stand = await createOrderStandWithoutPassword(ids);

    await setLanguage(stand.buyer.id, language);
    await buyAsAthlete(stand);

    const [letter] = await sendLetters(stand, createFakeEmail());
    const { html = "", text = "" } = letter?.email ?? {};

    expect(addressesIn(html)).toEqual([
      `http://localhost:3002/invite/${linkIn({ text })}?lang=${language}`,
    ]);
    expect(html).not.toContain(stand.buyer.email);
  });

  it("tells the subscription as it stands at the sending, in the language it was owed in", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await setLanguage(stand.buyer.id, "uk");
    await buyAsAthlete(stand, { autoRenew: true });
    await cleanupRaw.subscription.updateMany({
      where: { userId: stand.buyer.id },
      data: { status: "CANCELED", canceledAt: PURCHASE_NOW },
    });

    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(letter?.email.text).toContain(
      "Доступ відкрито до 7 квітня 2027. Підписка лишається скасованою, тож списань більше не буде.",
    );
    expect(letter?.email.text).not.toContain("пароля не буде, підписка не продовжиться");
  });
});
