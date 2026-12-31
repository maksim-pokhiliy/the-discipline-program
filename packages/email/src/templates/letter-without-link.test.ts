import { describe, expect, it } from "vitest";

import { activeWording, type PaidNoticeFacts } from "./subscription-wording";

const ENDS_AT = new Date("2027-01-28T12:05:00.000Z");
const FACTS: PaidNoticeFacts = {
  productTitle: "Strength Base",
  amountCents: 150_000,
  currency: "UAH",
  accessEndsAt: ENDS_AT,
  nextChargeAt: ENDS_AT,
  isCanceled: false,
};
const MISSING = { ...FACTS, isPasswordMissing: true };

describe("a payment letter without a link", () => {
  it.each([
    [
      "en",
      "If your account still has no password on 28 January 2027, the subscription will not renew.",
    ],
    ["uk", "Якщо до 28 січня 2027 пароля не буде, підписка не продовжиться."],
  ])(
    "ends with the condition of the renewal while the password is missing: %s",
    (language, end) => {
      const { paragraphs } = activeWording(MISSING, language);

      expect(paragraphs).toEqual([...activeWording(FACTS, language).paragraphs, end]);
    },
  );

  it.each([
    ["the account has a password", { ...FACTS, isPasswordMissing: false }],
    ["the subscription is cancelled", { ...MISSING, isCanceled: true }],
    ["no charge is ahead", { ...MISSING, nextChargeAt: null }],
  ])("says nothing of it when %s", (_name, facts) => {
    expect(activeWording(facts).paragraphs).toHaveLength(2);
  });
});
