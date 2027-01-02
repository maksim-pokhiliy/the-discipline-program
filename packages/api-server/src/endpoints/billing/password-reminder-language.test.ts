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
import { createFakeEmail } from "../../test/fake-email";
import { takePasswordAway } from "../../test/no-password-fixtures";
import { cleanupOrderFixtures } from "../../test/order-fixtures";
import { sendLetters } from "../../test/order-flows";
import {
  createNewcomer,
  oweReminder,
  receiveReminder,
  REMINDED_AT,
} from "../../test/password-reminder-fixtures";
import { type PurchaseStand } from "../../test/purchase-stand";

const HREF = /\bhref="([^"]*)"/g;
const LANGUAGE = /<html\b[^>]*\blang="([^"]*)"/;
const SUM_OR_CHARGE = /UAH|₴|charge|списа/i;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
  await closeSiteLanguages();
});

const LETTERS: [language: string, linesOf: (title: string) => string[]][] = [
  [
    "en",
    (title) => [
      "Hi,",
      `${title} is paid until 21 March 2027, 14:00 Kyiv time. If your account still has no password on 21 March 2027, the subscription will not renew.`,
      "Your account has no password yet. Set it with the button below, and you can sign in.",
      "Set your password",
      "This link works for 72 hours, until 21 March 2027, 14:00 Kyiv time. If you ask for a new letter, this link stops working. If you did not expect this email, you can safely ignore it.",
    ],
  ],
  [
    "uk",
    (title) => [
      "Привіт!",
      `Програму «${title}» оплачено до 21 березня 2027, 14:00 за Києвом. Якщо до 21 березня 2027 пароля не буде, підписка не продовжиться.`,
      "В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.",
      "Встановити пароль",
      "Посилання діє 72 години, до 21 березня 2027, 14:00 за Києвом.",
    ],
  ],
];

describe("the letter of the reminder", () => {
  it.each(LETTERS)(
    "leads to the page of its link alone, and names no person, no sum and no charge: %s",
    async (language, linesOf) => {
      const { stand } = await createNewcomer(ids);
      const { buyer, onSale } = stand;
      const mail = createFakeEmail();

      await takePasswordAway(buyer.id, { isNameFromPurchase: false });
      await setLanguage(buyer.id, language);

      const plainToken = await receiveReminder(stand, REMINDED_AT, mail);
      const { html = "", text = "" } = mail.sent[0]?.email ?? {};
      const addresses = new Set([...html.matchAll(HREF)].map(([, href]) => href));

      expect(linesOf(onSale.product.title).filter((line) => !text.includes(line))).toEqual([]);
      expect([...addresses]).toEqual([
        `http://localhost:3002/invite/${plainToken}?lang=${language}`,
      ]);
      expect(text.replaceAll(plainToken, "")).not.toMatch(SUM_OR_CHARGE);
      expect(buyer.name).toEqual(expect.stringContaining("Test User"));
      expect(text).not.toContain("Test User");
    },
  );
});

const openTranslated = async (stand: PurchaseStand): Promise<void> => {
  await openSiteLanguage();
  await translateProgram(stand);
};

type Reader = {
  reader: string;
  locale: string | null;
  prepare: (stand: PurchaseStand) => Promise<void>;
  language: "en" | "uk";
  isTranslated: boolean;
};

const READERS: Reader[] = [
  {
    reader: "uk, translated title",
    locale: "uk",
    prepare: openTranslated,
    language: "uk",
    isTranslated: true,
  },
  {
    reader: "uk, original title",
    locale: "uk",
    prepare: () => openSiteLanguage(),
    language: "uk",
    isTranslated: false,
  },
  {
    reader: "en",
    locale: "en",
    prepare: openTranslated,
    language: "en",
    isTranslated: false,
  },
  {
    reader: "pl, without words",
    locale: "pl",
    prepare: openTranslated,
    language: "en",
    isTranslated: false,
  },
  {
    reader: "none",
    locale: null,
    prepare: openTranslated,
    language: "en",
    isTranslated: false,
  },
];

const SUBJECTS = {
  en: "Set your password by 21 March 2027",
  uk: "Встанови пароль до 21 березня 2027",
};

describe("the language of the reminder", () => {
  it.each(READERS)("is that of the account: $reader", async (reader) => {
    const { locale, prepare, language, isTranslated } = reader;
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();
    const title = isTranslated ? UKRAINIAN_TITLE : stand.onSale.product.title;

    await prepare(stand);
    await setLanguage(stand.buyer.id, locale);
    await receiveReminder(stand, REMINDED_AT, mail);

    expect(mail.sent[0]?.email.subject).toBe(`${SUBJECTS[language]}: ${title}`);
    expect(LANGUAGE.exec(mail.sent[0]?.email.html ?? "")?.[1]).toBe(language);
  });

  it("stays what it was at the owing when the account changes it", async () => {
    const { stand } = await createNewcomer(ids);

    await openTranslated(stand);
    await setLanguage(stand.buyer.id, "uk");
    await oweReminder(stand);
    await setLanguage(stand.buyer.id, "en");

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters.map(({ email }) => email.subject)).toEqual([
      `${SUBJECTS.uk}: ${UKRAINIAN_TITLE}`,
    ]);
  });
});
