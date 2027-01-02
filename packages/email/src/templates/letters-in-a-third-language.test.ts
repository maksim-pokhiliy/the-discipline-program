import { describe, expect, it, vi } from "vitest";

import { letterLanguageOf } from "..";
import { renderEmail } from "../render";
import { LINK, NEWCOMER, PROFILE_URL, RESET_URL } from "../test/letter-facts";
import { readLetter } from "../test/letter-reading";
import { type LetterTexts } from "../words/en";
import type * as Sets from "../words/sets";

import { passwordResetEmail } from "./password-reset";
import { subscriptionNoticeEmail } from "./subscription-notice";
import { newcomerWording } from "./subscription-wording";

vi.mock("../words/sets", async (importOriginal) => {
  const original = await importOriginal<typeof Sets>();
  const texts: LetterTexts = JSON.parse(
    JSON.stringify(original.LETTER_SETS["en"]?.texts, (_key, words: unknown) =>
      typeof words === "string" ? `[pl] ${words}` : words,
    ),
  );

  return {
    ...original,
    LETTER_SETS: {
      ...original.LETTER_SETS,
      pl: { format: { tag: "pl", amount: "{symbol} {value}" }, texts },
    },
  };
});

describe("a language whose set is added to the others", () => {
  it("is a language that a letter can have", () => {
    expect(letterLanguageOf("pl")).toBe("pl");
    expect(letterLanguageOf("uk")).toBe("uk");
    expect(letterLanguageOf("de")).toBe("en");
  });

  it("speaks in a letter of the account", async () => {
    const letter = await renderEmail(passwordResetEmail, {
      resetUrl: RESET_URL,
      recipientName: "Ola",
      expiresInHours: 2,
      language: "pl",
    });

    expect(readLetter(letter)).toMatchObject({
      language: "pl",
      subject: "[pl] Reset your password",
      heading: ["[pl] Reset your password"],
      links: [{ words: "[pl] Choose a new password" }, { words: RESET_URL }],
    });
    expect(readLetter(letter).lines[1]).toBe("[pl] Hi Ola,");
  });

  it("writes days, moments and amounts of its own in a letter about a subscription", async () => {
    const letter = await renderEmail(subscriptionNoticeEmail, {
      ...newcomerWording(
        {
          ...NEWCOMER,
          productTitle: "Base",
          amountCents: 90_050,
          nextChargeAt: NEWCOMER.accessEndsAt,
        },
        "pl",
      ),
      language: "pl",
      profileUrl: PROFILE_URL,
      passwordLink: LINK,
    });

    expect(readLetter(letter).lines).toEqual([
      "[pl] THE DISCIPLINE PROGRAM",
      "[pl] Hi,",
      "[pl] We received your payment of ₴ 900,50 for Base.",
      "[pl] Your access lasts until 29 stycznia 2027. [pl] It renews by itself, and the next charge is on 29 stycznia 2027.",
      "[pl] Your account has no password yet. Set it with the button below, and you can sign in.",
      "[pl] If your account still has no password on 29 stycznia 2027, the subscription will not renew.",
      "[pl] Or copy this link:",
      "[pl] This link works for 72 hours, until [pl] 1 lipca 2027, 12:30 Kyiv time. [pl] If you ask for a new letter, this link stops working. [pl] If you did not expect this email, you can safely ignore it.",
      "[pl] The Discipline Program · This is an automated message.",
    ]);
  });
});
