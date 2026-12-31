import { describe, expect, it } from "vitest";

import { ENDING, PAID, PROGRAM_CLOSED } from "../test/letter-facts";

import { activeWording, canceledWording, programClosedWording } from "./subscription-wording";

const dayIn = (language: string, instant: string): string | undefined =>
  canceledWording({ ...ENDING, accessEndsAt: new Date(instant), isAccessOver: false }, language)
    .paragraphs[1];

const momentIn = (language: string, instant: string): string | undefined =>
  programClosedWording(
    { ...PROGRAM_CLOSED, accessEndsAt: new Date(instant), isInGrace: true },
    language,
  ).paragraphs[1];

const paidIn = (language: string, amountCents: number, currency: string): string | undefined =>
  activeWording({ ...PAID, productTitle: "Base", amountCents, currency }, language).paragraphs[0];

describe("a day in a Ukrainian letter", () => {
  it.each([
    ["2027-01-29T12:05:00.000Z", "29 січня 2027"],
    ["2027-01-29T21:59:59.000Z", "29 січня 2027"],
    ["2027-01-29T22:00:00.000Z", "30 січня 2027"],
    ["2027-07-10T20:59:59.000Z", "10 липня 2027"],
    ["2027-07-10T21:00:00.000Z", "11 липня 2027"],
    ["2027-12-31T22:00:00.000Z", "1 січня 2028"],
  ])("is the one of Kyiv: %s is %s", (instant, day) => {
    expect(dayIn("uk", instant)).toBe(`Доступ відкрито до ${day}.`);
  });
});

describe("a moment in a Ukrainian letter", () => {
  it.each([
    ["in winter time", "2027-01-29T12:05:00.000Z", "29 січня 2027, 14:05"],
    ["in summer time", "2027-07-01T09:30:00.000Z", "1 липня 2027, 12:30"],
    ["at midnight", "2027-03-10T22:00:00.000Z", "11 березня 2027, 00:00"],
    ["before the clocks go forward", "2027-03-28T00:59:00.000Z", "28 березня 2027, 02:59"],
    ["after they went forward", "2027-03-28T01:00:00.000Z", "28 березня 2027, 04:00"],
    ["after they went back", "2027-10-31T01:30:00.000Z", "31 жовтня 2027, 03:30"],
  ])("is the one of Kyiv %s", (_name, instant, moment) => {
    expect(momentIn("uk", instant)).toBe(`Доступ відкрито до ${moment} за Києвом.`);
  });
});

describe("midnight in an English letter", () => {
  it("is 00:00 of the new day", () => {
    expect(momentIn("en", "2027-03-10T22:00:00.000Z")).toBe(
      "Your access lasts until 11 March 2027, 00:00 Kyiv time.",
    );
  });
});

describe("an amount in a letter", () => {
  it.each([
    [100_000, "UAH", "1\u00A0000\u00A0₴"],
    [120_050, "UAH", "1\u00A0200,50\u00A0₴"],
    [1_200_050, "UAH", "12\u00A0000,50\u00A0₴"],
    [1_200_000, "UAH", "12\u00A0000\u00A0₴"],
    [5, "UAH", "0,05\u00A0₴"],
    [100_000, "USD", "1\u00A0000\u00A0$"],
    [100_000, "EUR", "1\u00A0000\u00A0€"],
  ])("of %i cents in %s is Ukrainian", (cents, currency, amount) => {
    expect(paidIn("uk", cents, currency)).toBe(`Ми отримали оплату за «Base»: ${amount}.`);
  });

  it.each([
    [100_000, "UAH", "1,000 UAH"],
    [120_050, "UAH", "1,200.50 UAH"],
    [1_200_000, "UAH", "12,000 UAH"],
    [100_000, "USD", "1,000 USD"],
    [100_000, "EUR", "1,000 EUR"],
  ])("of %i cents in %s is English", (cents, currency, amount) => {
    expect(paidIn("en", cents, currency)).toBe(`We received your payment of ${amount} for Base.`);
  });
});
