import { describe, expect, it } from "vitest";

import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  endsSoonWording,
  lastDayWording,
  programClosedWording,
  renewedWording,
} from "./subscription-wording";

const productTitle = "Strength Block";
const FAR = new Date("2027-06-01T09:00:00.000Z");

const paidFacts = (amountCents: number, accessEndsAt = FAR) => ({
  productTitle,
  amountCents,
  currency: "UAH",
  accessEndsAt,
  nextChargeAt: null,
  isCanceled: false,
});

describe("an amount in an email", () => {
  it.each([
    [120_000, "1,200 UAH"],
    [120_050, "1,200.50 UAH"],
    [99_999_999, "999,999.99 UAH"],
    [1, "0.01 UAH"],
  ])("reads %i cents as %s", (cents, amount) => {
    expect(activeWording(paidFacts(cents)).paragraphs[0]).toBe(
      `We received your payment of ${amount} for Strength Block.`,
    );
    expect(renewedWording(paidFacts(cents)).paragraphs[0]).toBe(
      `We charged ${amount} to your card for Strength Block.`,
    );
  });
});

const HOURS: [instant: string, hour: string][] = [
  ["2027-03-28T00:59:00.000Z", "28 March 2027, 02:59 Kyiv time"],
  ["2027-03-28T01:00:00.000Z", "28 March 2027, 04:00 Kyiv time"],
  ["2027-10-31T00:30:00.000Z", "31 October 2027, 03:30 Kyiv time"],
  ["2027-10-31T01:30:00.000Z", "31 October 2027, 03:30 Kyiv time"],
  ["2027-03-10T22:05:00.000Z", "11 March 2027, 00:05 Kyiv time"],
];

describe("an hour in an email", () => {
  it.each(HOURS)("reads %s as %s wherever one is named", (instant, hour) => {
    const at = new Date(instant);
    const failed = { productTitle, hasCard: true };

    expect(chargeFailedWording({ ...failed, graceEndsAt: at, repeatAt: at }).paragraphs[1]).toBe(
      `Your access stays open for 48 hours until ${hour}. We will try the same card once more after ${hour}.`,
    );
    expect(lastDayWording({ ...failed, graceEndsAt: at, hasRetryLeft: true }).paragraphs[1]).toBe(
      `Your access closes on ${hour}. We will not charge this card again on our own.`,
    );
    expect(
      programClosedWording({
        productTitle,
        accessEndsAt: at,
        isInGrace: true,
        isAccessOver: false,
      }).paragraphs[1],
    ).toBe(`Your access lasts until ${hour}.`);
  });
});

const DATES: [instant: string, date: string][] = [
  ["2027-03-10T21:59:59.000Z", "10 March 2027"],
  ["2027-03-10T22:00:00.000Z", "11 March 2027"],
  ["2027-07-10T20:59:59.000Z", "10 July 2027"],
  ["2027-07-10T21:00:00.000Z", "11 July 2027"],
];

describe("a date in an email", () => {
  it.each(DATES)("reads %s as %s, the day it is in Kyiv", (instant, date) => {
    const at = new Date(instant);

    expect(endsSoonWording({ productTitle, accessEndsAt: at, canBuyAgain: false })).toEqual({
      subject: `Ending on ${date}: Strength Block`,
      paragraphs: [`Your access to Strength Block ends on ${date}. It does not renew by itself.`],
    });
    expect(
      canceledWording({ productTitle, accessEndsAt: at, isAccessOver: false }).paragraphs[1],
    ).toBe(`Your access lasts until ${date}.`);
    expect(activeWording({ ...paidFacts(100, at), nextChargeAt: at }).paragraphs[1]).toBe(
      `Your access lasts until ${date}. It renews by itself, and the next charge is on ${date}.`,
    );
  });
});
