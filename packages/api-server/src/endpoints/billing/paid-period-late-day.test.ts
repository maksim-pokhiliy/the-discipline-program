import { describe, expect, it } from "vitest";

import { PeriodUnit } from "@repo/contracts/common";

import { buildState } from "./__fixtures__/subscription-states";
import { applyPayment } from "./paid-period";

const ONE_DAY = { periodCount: 1, periodUnit: PeriodUnit.DAY };
const OLD_END = "2027-05-31T09:00:00.000Z";
const NEXT_END = "2027-06-01T09:00:00.000Z";

type LateCase = [name: string, oldEnd: string, paidAt: string, start: string, nextEnd: string];

const LATE_PAYMENTS: LateCase[] = [
  [
    "continues from the old end when paid 23 hours after it",
    OLD_END,
    "2027-06-01T08:00:00.000Z",
    OLD_END,
    NEXT_END,
  ],
  [
    "continues from the old end when paid a millisecond before that day is over",
    OLD_END,
    "2027-06-01T08:59:59.999Z",
    OLD_END,
    NEXT_END,
  ],
  [
    "starts at the payment when that day is over at the payment",
    OLD_END,
    "2027-06-01T09:00:00.000Z",
    "2027-06-01T09:00:00.000Z",
    "2027-06-02T09:00:00.000Z",
  ],
  [
    "starts at the payment when paid 30 hours after the old end",
    OLD_END,
    "2027-06-01T15:00:00.000Z",
    "2027-06-01T15:00:00.000Z",
    "2027-06-02T15:00:00.000Z",
  ],
  [
    "starts at the payment when paid exactly 48 hours after the old end",
    OLD_END,
    "2027-06-02T09:00:00.000Z",
    "2027-06-02T09:00:00.000Z",
    "2027-06-03T09:00:00.000Z",
  ],
  [
    "starts at the payment when the 23 hours of the spring day are over at the payment",
    "2027-03-27T08:00:00.000Z",
    "2027-03-28T07:00:00.000Z",
    "2027-03-28T07:00:00.000Z",
    "2027-03-29T07:00:00.000Z",
  ],
];

describe("a renewal of an active subscription with a one-day tariff", () => {
  it.each(LATE_PAYMENTS)("%s", (_name, oldEnd, paidAt, start, nextEnd) => {
    const periodStart = new Date(start);
    const periodEnd = new Date(nextEnd);

    expect(
      applyPayment(buildState({ currentPeriodEnd: new Date(oldEnd) }), {
        kind: "renewal",
        paidAt: new Date(paidAt),
        period: ONE_DAY,
      }),
    ).toStrictEqual({
      next: buildState({ currentPeriodStart: periodStart, currentPeriodEnd: periodEnd }),
      periodStart,
      periodEnd,
    });
  });
});
