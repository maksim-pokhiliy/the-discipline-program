import { describe, expect, it } from "vitest";

import { type RenderedEmail, renderEmail } from "../render";
import {
  CHARGED_AT,
  ENDING,
  ENDS_AT,
  FAILED,
  LAST_DAY,
  LINK,
  LINK_URL,
  NEWCOMER,
  PAID,
  PROFILE_URL,
  PROGRAM_CLOSED,
  PROGRAMS_URL,
  RESET_URL,
  TITLE,
} from "../test/letter-facts";
import { linesOfText, readLetter, textsOfOtherLanguages } from "../test/letter-reading";

import { invitationEmail } from "./invitation";
import { passwordResetEmail } from "./password-reset";
import { type SubscriptionNotice, subscriptionNoticeEmail } from "./subscription-notice";
import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  closedWording,
  endsSoonWording,
  lastDayWording,
  newcomerWording,
  noPasswordWording,
  programClosedWording,
  renewedWording,
  type SubscriptionWording,
} from "./subscription-wording";

const WORDMARK = "THE DISCIPLINE PROGRAM";
const FOOTER = "The Discipline Program · Це автоматичний лист.";
const COPY_LINK = "Або скопіюй це посилання:";
const GREETING = "Привіт!";
const SMALL_PRINT_OF_LINK =
  "Посилання діє 72 години, до 1 липня 2027, 12:30 за Києвом. Якщо попросиш новий лист, це посилання перестане діяти. Якщо цей лист прийшов помилково, просто не зважай на нього.";
const NEXT_CHARGE = { nextChargeAt: CHARGED_AT };
const IN_GRACE = { isInGrace: true };
const OVER = { isAccessOver: true };
const CANCELLED = { isCanceled: true };

const expectInText = (letter: RenderedEmail, lines: string[]): void => {
  expect(linesOfText(letter).filter((line) => lines.includes(line))).toEqual(lines);
};

type Address = Pick<SubscriptionNotice, "passwordLink" | "programsUrl">;

const renderNotice = (
  write: (language: string) => SubscriptionWording,
  address: Address = {},
): Promise<RenderedEmail> =>
  renderEmail(subscriptionNoticeEmail, {
    ...write("uk"),
    language: "uk",
    profileUrl: PROFILE_URL,
    ...address,
  });

type Variant = [
  name: string,
  write: (language: string) => SubscriptionWording,
  subject: string,
  paragraphs: string[],
];

const LETTERS: Variant[] = [
  [
    "ACTIVE that renews",
    (language) => activeWording({ ...PAID, ...NEXT_CHARGE }, language),
    `Оплату отримано: ${TITLE}`,
    [
      "Ми отримали оплату за «База сили»: 1\u00A0000\u00A0₴.",
      "Доступ відкрито до 29 січня 2027. Підписка продовжиться автоматично, наступне списання буде 30 січня 2027.",
    ],
  ],
  [
    "ACTIVE for one period",
    (language) => activeWording(PAID, language),
    `Оплату отримано: ${TITLE}`,
    [
      "Ми отримали оплату за «База сили»: 1\u00A0000\u00A0₴.",
      "Доступ відкрито до 29 січня 2027. Автоматично доступ не продовжиться.",
    ],
  ],
  [
    "ACTIVE of a cancelled one",
    (language) => activeWording({ ...PAID, ...CANCELLED }, language),
    `Оплату отримано: ${TITLE}`,
    [
      "Ми отримали оплату за «База сили»: 1\u00A0000\u00A0₴.",
      "Доступ відкрито до 29 січня 2027. Підписка лишається скасованою, тож списань більше не буде.",
    ],
  ],
  [
    "RENEWED that renews",
    (language) => renewedWording({ ...PAID, ...NEXT_CHARGE }, language),
    `Підписку продовжено: ${TITLE}`,
    [
      "Ми списали з картки 1\u00A0000\u00A0₴ за «База сили».",
      "Тепер доступ відкрито до 29 січня 2027. Наступне списання буде 30 січня 2027.",
    ],
  ],
  [
    "RENEWED for the last time",
    (language) => renewedWording(PAID, language),
    `Підписку продовжено: ${TITLE}`,
    [
      "Ми списали з картки 1\u00A0000\u00A0₴ за «База сили».",
      "Тепер доступ відкрито до 29 січня 2027. Списань більше не буде.",
    ],
  ],
  [
    "RENEWED of a cancelled one",
    (language) => renewedWording({ ...PAID, ...CANCELLED }, language),
    `Підписку продовжено: ${TITLE}`,
    [
      "Ми списали з картки 1\u00A0000\u00A0₴ за «База сили».",
      "Тепер доступ відкрито до 29 січня 2027. Підписка лишається скасованою, тож списань більше не буде.",
    ],
  ],
  [
    "CHARGE_FAILED with a card",
    (language) => chargeFailedWording({ ...FAILED, hasCard: true }, language),
    `Оплата не пройшла: ${TITLE}`,
    [
      "Не вдалося списати з картки оплату за «База сили».",
      "Доступ лишається відкритим ще 48 годин, до 31 січня 2027, 14:05 за Києвом. Ми спробуємо списати з цієї картки ще раз після 30 січня 2027, 14:05 за Києвом.",
      "Щоб зберегти доступ, відкрий профіль і спробуй цю картку ще раз або оплати новою.",
    ],
  ],
  [
    "CHARGE_FAILED without a card",
    (language) => chargeFailedWording({ ...FAILED, hasCard: false }, language),
    `Оплата не пройшла: ${TITLE}`,
    [
      "Ми не змогли отримати оплату за «База сили», бо не маємо збереженої картки.",
      "Доступ лишається відкритим ще 48 годин, до 31 січня 2027, 14:05 за Києвом.",
      "Щоб зберегти доступ, відкрий профіль і оплати новою карткою.",
    ],
  ],
  [
    "LAST_DAY with a card and a try left",
    (language) => lastDayWording({ ...LAST_DAY, hasCard: true, hasRetryLeft: true }, language),
    `Доступ скоро закриється: ${TITLE}`,
    [
      "Ми ще раз спробували списати оплату за «База сили», але вона не пройшла.",
      "Доступ закриється 31 січня 2027, 14:05 за Києвом. Самі ми більше не списуватимемо з цієї картки.",
      "Щоб зберегти доступ, відкрий профіль і спробуй цю картку ще раз або оплати новою.",
    ],
  ],
  [
    "LAST_DAY with a card and no try left",
    (language) => lastDayWording({ ...LAST_DAY, hasCard: true, hasRetryLeft: false }, language),
    `Доступ скоро закриється: ${TITLE}`,
    [
      "Ми ще раз спробували списати оплату за «База сили», але вона не пройшла.",
      "Доступ закриється 31 січня 2027, 14:05 за Києвом. Самі ми більше не списуватимемо з цієї картки.",
      "Щоб зберегти доступ, відкрий профіль і оплати новою карткою.",
    ],
  ],
  [
    "LAST_DAY without a card",
    (language) => lastDayWording({ ...LAST_DAY, hasCard: false, hasRetryLeft: false }, language),
    `Доступ скоро закриється: ${TITLE}`,
    [
      "Ми досі не маємо картки, щоб отримати оплату за «База сили».",
      "Доступ закриється 31 січня 2027, 14:05 за Києвом.",
      "Щоб зберегти доступ, відкрий профіль і оплати новою карткою.",
    ],
  ],
  [
    "CLOSED on sale",
    (language) => closedWording({ productTitle: TITLE, canBuyAgain: true }, language),
    `Доступ закрито: ${TITLE}`,
    [
      "Ми не отримали оплату за «База сили», тому доступ закрито.",
      "Щоб повернутися, відкрий профіль і купи доступ ще раз.",
    ],
  ],
  [
    "CLOSED not on sale",
    (language) => closedWording({ productTitle: TITLE, canBuyAgain: false }, language),
    `Доступ закрито: ${TITLE}`,
    ["Ми не отримали оплату за «База сили», тому доступ закрито."],
  ],
  [
    "CANCELED before the end",
    (language) => canceledWording({ ...ENDING, isAccessOver: false }, language),
    `Підписку скасовано: ${TITLE}`,
    [
      "Підписку на «База сили» скасовано. Списань більше не буде.",
      "Доступ відкрито до 29 січня 2027.",
    ],
  ],
  [
    "CANCELED with the access closed",
    (language) => canceledWording({ ...ENDING, isAccessOver: true }, language),
    `Підписку скасовано: ${TITLE}`,
    [
      "Підписку на «База сили» скасовано. Списань більше не буде.",
      "Доступ закрився після скасування.",
    ],
  ],
  [
    "ENDS_SOON on sale",
    (language) => endsSoonWording({ ...ENDING, canBuyAgain: true }, language),
    `Доступ закінчується 29 січня 2027: ${TITLE}`,
    [
      "Доступ до «База сили» закінчується 29 січня 2027. Автоматично доступ не продовжиться.",
      "Щоб продовжити, відкрий профіль і оплати наступний період.",
    ],
  ],
  [
    "ENDS_SOON not on sale",
    (language) => endsSoonWording({ ...ENDING, canBuyAgain: false }, language),
    `Доступ закінчується 29 січня 2027: ${TITLE}`,
    ["Доступ до «База сили» закінчується 29 січня 2027. Автоматично доступ не продовжиться."],
  ],
  [
    "PROGRAM_CLOSED with the access open",
    (language) => programClosedWording(PROGRAM_CLOSED, language),
    `Підписка не продовжиться: ${TITLE}`,
    [
      "Підписка на «База сили» не продовжиться, бо програма більше недоступна. Списань більше не буде.",
      "Доступ відкрито до 29 січня 2027.",
    ],
  ],
  [
    "PROGRAM_CLOSED in the grace",
    (language) => programClosedWording({ ...PROGRAM_CLOSED, ...IN_GRACE }, language),
    `Підписка не продовжиться: ${TITLE}`,
    [
      "Підписка на «База сили» не продовжиться, бо програма більше недоступна. Списань більше не буде.",
      "Доступ відкрито до 29 січня 2027, 14:05 за Києвом.",
    ],
  ],
  [
    "PROGRAM_CLOSED with the access over",
    (language) => programClosedWording({ ...PROGRAM_CLOSED, ...OVER }, language),
    `Підписка не продовжиться: ${TITLE}`,
    [
      "Підписка на «База сили» не продовжиться, бо програма більше недоступна. Списань більше не буде.",
      "Доступ закінчився.",
    ],
  ],
];

describe("a Ukrainian letter about a subscription", () => {
  it.each(LETTERS)("%s", async (_name, write, subject, paragraphs) => {
    const letter = await renderNotice(write);

    expect(readLetter(letter)).toEqual({
      language: "uk",
      subject,
      preview: subject,
      heading: [subject],
      lines: [WORDMARK, GREETING, ...paragraphs, COPY_LINK, FOOTER],
      links: [
        { href: PROFILE_URL, words: "Відкрити профіль" },
        { href: PROFILE_URL, words: PROFILE_URL },
      ],
    });
    expectInText(letter, [
      WORDMARK,
      GREETING,
      ...paragraphs,
      `Відкрити профіль ${PROFILE_URL}`,
      COPY_LINK,
      PROFILE_URL,
      FOOTER,
    ]);
    expect(textsOfOtherLanguages(letter, "uk")).toEqual([]);
  });
});

const SET_PASSWORD =
  "В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.";

const NEWCOMERS: [name: string, facts: Partial<typeof NEWCOMER> | object, rest: string[]][] = [
  [
    "that renews",
    NEXT_CHARGE,
    [
      "Доступ відкрито до 29 січня 2027. Підписка продовжиться автоматично, наступне списання буде 30 січня 2027.",
      SET_PASSWORD,
      "Якщо до 30 січня 2027 пароля не буде, підписка не продовжиться.",
    ],
  ],
  [
    "for one period",
    {},
    ["Доступ відкрито до 29 січня 2027. Автоматично доступ не продовжиться.", SET_PASSWORD],
  ],
  [
    "of a cancelled one",
    { ...NEXT_CHARGE, ...CANCELLED },
    [
      "Доступ відкрито до 29 січня 2027. Підписка лишається скасованою, тож списань більше не буде.",
      SET_PASSWORD,
    ],
  ],
  [
    "in the grace",
    { ...NEXT_CHARGE, ...IN_GRACE },
    ["Доступ відкрито до 29 січня 2027, 14:05 за Києвом.", SET_PASSWORD],
  ],
  [
    "of an access that is over",
    { ...NEXT_CHARGE, ...OVER },
    ["Доступ закінчився 29 січня 2027.", SET_PASSWORD],
  ],
];

describe("a Ukrainian letter with a link to set the password", () => {
  it.each(NEWCOMERS)("%s", async (_name, facts, rest) => {
    const letter = await renderNotice(
      (language) => newcomerWording({ ...NEWCOMER, ...facts }, language),
      { passwordLink: LINK },
    );
    const subject = `Оплату отримано: ${TITLE}`;
    const paragraphs = ["Ми отримали оплату за «База сили»: 1\u00A0000\u00A0₴.", ...rest];

    expect(readLetter(letter)).toEqual({
      language: "uk",
      subject,
      preview: subject,
      heading: [subject],
      lines: [WORDMARK, GREETING, ...paragraphs, COPY_LINK, SMALL_PRINT_OF_LINK, FOOTER],
      links: [
        { href: LINK_URL, words: "Встановити пароль" },
        { href: LINK_URL, words: LINK_URL },
      ],
    });
    expectInText(letter, [
      ...paragraphs,
      `Встановити пароль ${LINK_URL}`,
      COPY_LINK,
      LINK_URL,
      SMALL_PRINT_OF_LINK,
    ]);
    expect(textsOfOtherLanguages(letter, "uk")).toEqual([]);
  });
});

const NOT_RENEWED =
  "Підписка на «База сили» не продовжилася, бо на кінець оплаченого періоду в акаунті не було пароля. За новий період ми нічого не списали.";

const NO_PASSWORD: [name: string, facts: object, rest: string[]][] = [
  [
    "over, on sale",
    { ...OVER, canBuyAgain: true },
    ["Доступ закінчився 29 січня 2027.", "Щоб повернутися, купи доступ ще раз на сайті."],
  ],
  ["over, not on sale", { ...OVER, canBuyAgain: false }, ["Доступ закінчився 29 січня 2027."]],
  [
    "in the grace, on sale",
    { ...IN_GRACE, canBuyAgain: true },
    [
      "Доступ відкрито до 29 січня 2027, 14:05 за Києвом.",
      "Щоб повернутися, купи доступ ще раз на сайті.",
    ],
  ],
  [
    "in the grace, not on sale",
    { ...IN_GRACE, canBuyAgain: false },
    ["Доступ відкрито до 29 січня 2027, 14:05 за Києвом."],
  ],
];

describe("a Ukrainian letter about a renewal that stopped without a password", () => {
  it.each(NO_PASSWORD)("%s", async (_name, facts, rest) => {
    const letter = await renderNotice(
      (language) =>
        noPasswordWording(
          {
            productTitle: TITLE,
            accessEndsAt: ENDS_AT,
            isInGrace: false,
            isAccessOver: false,
            canBuyAgain: false,
            ...facts,
          },
          language,
        ),
      { programsUrl: PROGRAMS_URL },
    );
    const subject = `Підписку не продовжено: ${TITLE}`;

    expect(readLetter(letter)).toEqual({
      language: "uk",
      subject,
      preview: subject,
      heading: [subject],
      lines: [WORDMARK, GREETING, NOT_RENEWED, ...rest, COPY_LINK, FOOTER],
      links: [
        { href: PROGRAMS_URL, words: "Переглянути програми" },
        { href: PROGRAMS_URL, words: PROGRAMS_URL },
      ],
    });
    expect(textsOfOtherLanguages(letter, "uk")).toEqual([]);
  });
});

const ACCOUNT_LETTERS = {
  invitation: {
    render: (recipientName: string | null | undefined, expiresInHours = 72) =>
      renderEmail(invitationEmail, {
        inviteUrl: LINK_URL,
        expiresInHours,
        language: "uk",
        ...(recipientName === undefined ? {} : { recipientName }),
      }),
    subject: "Запрошення до The Discipline Program",
    preview: "Запрошуємо тебе до The Discipline Program: встанови пароль, щоб почати",
    text: "Запрошуємо тебе до The Discipline Program. Натисни кнопку нижче, щоб встановити пароль і активувати акаунт.",
    button: "Встановити пароль",
    url: LINK_URL,
    rest: "Якщо цей лист прийшов помилково, просто не зважай на нього.",
  },
  reset: {
    render: (recipientName: string | null | undefined, expiresInHours = 72) =>
      renderEmail(passwordResetEmail, {
        resetUrl: RESET_URL,
        expiresInHours,
        language: "uk",
        ...(recipientName === undefined ? {} : { recipientName }),
      }),
    subject: "Встанови новий пароль",
    preview: "Встанови новий пароль",
    text: "Ми отримали запит на зміну пароля. Натисни кнопку нижче, щоб встановити новий.",
    button: "Встановити новий пароль",
    url: RESET_URL,
    rest: "Якщо запит не від тебе, просто не зважай на цей лист: пароль не зміниться.",
  },
};

const GREETINGS: [name: string, recipientName: string | null | undefined, greeting: string][] = [
  ["a name", "Ольга", "Привіт, Ольга!"],
  ["null for a name", null, "Привіт!"],
  ["no name", undefined, "Привіт!"],
  ["an empty name", "", "Привіт!"],
];

const HOURS: [hours: number, sentence: string][] = [
  [1, "Посилання діє 1 годину"],
  [2, "Посилання діє 2 години"],
  [5, "Посилання діє 5 годин"],
  [21, "Посилання діє 21 годину"],
  [48, "Посилання діє 48 годин"],
  [72, "Посилання діє 72 години"],
];

describe.each(["invitation", "reset"] as const)("a Ukrainian letter of the account: %s", (kind) => {
  const { render, subject, preview, text, button, url, rest } = ACCOUNT_LETTERS[kind];

  it.each(GREETINGS)("greets by %s", async (_name, recipientName, greeting) => {
    const letter = await render(recipientName);
    const smallPrint = `Посилання діє 72 години. ${rest}`;

    expect(readLetter(letter)).toEqual({
      language: "uk",
      subject,
      preview,
      heading: [subject],
      lines: [WORDMARK, greeting, text, COPY_LINK, smallPrint, FOOTER],
      links: [
        { href: url, words: button },
        { href: url, words: url },
      ],
    });
    expectInText(letter, [greeting, text, `${button} ${url}`, COPY_LINK, url, smallPrint, FOOTER]);
    expect(textsOfOtherLanguages(letter, "uk")).toEqual([]);
  });

  it.each(HOURS)("counts %i hours", async (hours, sentence) => {
    expect(readLetter(await render(null, hours)).lines).toContain(`${sentence}. ${rest}`);
  });
});

describe("the small print of the link in Ukrainian", () => {
  it.each(HOURS)("counts %i hours", async (hours, sentence) => {
    const letter = await renderNotice((language) => newcomerWording(NEWCOMER, language), {
      passwordLink: { ...LINK, expiresInHours: hours },
    });

    expect(readLetter(letter).lines).toContain(
      `${sentence}, до 1 липня 2027, 12:30 за Києвом. Якщо попросиш новий лист, це посилання перестане діяти. Якщо цей лист прийшов помилково, просто не зважай на нього.`,
    );
  });
});
