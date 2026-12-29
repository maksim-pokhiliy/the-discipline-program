import { describe, expect, it } from "vitest";

import { Currency } from "@repo/contracts/common";

import type { PurchaseState, PurchaseStatus } from "../../infrastructure/payment";

import { readRefund, type RefundReading } from "./payment-refund";

const AMOUNT_CENTS = 120_000;
const PART_CENTS = 45_000;

const stateOf = (status: PurchaseStatus, returnedCents: number | null): PurchaseState => ({
  providerRef: "synthetic-invoice-0001",
  status,
  amountCents: AMOUNT_CENTS,
  currency: Currency.UAH,
  reference: "clz00000000000000000pur1",
  createdAt: new Date("2027-03-10T12:00:00.000Z"),
  modifiedAt: new Date("2027-03-12T12:00:00.000Z"),
  storedCard: null,
  paidWith: null,
  returnedCents,
  failureCode: null,
});

const FULL: RefundReading = { kind: "FULL", returnedCents: AMOUNT_CENTS };
const PARTIAL: RefundReading = { kind: "PARTIAL", returnedCents: PART_CENTS };
const NONE: RefundReading = { kind: "NONE" };

const READINGS: [
  name: string,
  status: PurchaseStatus,
  returnedCents: number | null,
  reading: RefundReading,
][] = [
  ["a refunded payment that does not tell how much", "REFUNDED", null, FULL],
  ["a refunded payment that tells 0", "REFUNDED", 0, FULL],
  ["a refunded payment that tells the whole amount", "REFUNDED", AMOUNT_CENTS, FULL],
  ["a refunded payment that tells less", "REFUNDED", PART_CENTS, PARTIAL],
  [
    "a refunded payment that tells all but a cent",
    "REFUNDED",
    AMOUNT_CENTS - 1,
    {
      kind: "PARTIAL",
      returnedCents: AMOUNT_CENTS - 1,
    },
  ],
  ["a successful payment that tells the whole amount", "SUCCEEDED", AMOUNT_CENTS, FULL],
  ["a successful payment that tells less", "SUCCEEDED", PART_CENTS, PARTIAL],
  ["a successful payment that tells 0", "SUCCEEDED", 0, NONE],
  ["a successful payment that tells nothing", "SUCCEEDED", null, NONE],
];

describe("readRefund", () => {
  it.each(READINGS)("reads %s", (_name, status, returnedCents, reading) => {
    expect(readRefund(stateOf(status, returnedCents))).toStrictEqual(reading);
  });
});
