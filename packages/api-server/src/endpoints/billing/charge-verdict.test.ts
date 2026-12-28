import { describe, expect, it } from "vitest";

import { chargeVerdictOf } from "./charge-verdict";

const ISSUER_CODES = [
  "6",
  ...["40", "41", "50", "51", "52", "54", "55", "56", "57", "58", "59", "60", "61", "62", "63"],
  ...["68", "71", "72", "75", "80", "81", "83"],
  ...["1034", "1035", "1045", "1064", "1080", "1165", "1193", "1200"],
  ...["1405", "1406", "1408", "1413", "1419", "1421", "1422", "1425", "1428", "1429", "1458"],
  "8004",
];

const BUYER_CODES = ["1014", "8001", "8002"];

const MERCHANT_CODES = [
  ...["67", "73", "74", "82", "84", "98"],
  ...["1000", "1005", "1010", "1036", "1044", "1053", "1054", "1056", "1066", "1090"],
  ...["1115", "1121", "1145", "1194"],
  ...["1407", "1411", "1420", "1433", "1436", "1439"],
  ...["8003", "8005", "8006"],
];

const API_CODES = ["1001", "1077", "1187"];

const verdictsOf = (codes: string[]): Record<string, string> =>
  Object.fromEntries(codes.map((code) => [code, chargeVerdictOf(code)]));

const allAre = (codes: string[], verdict: string): Record<string, string> =>
  Object.fromEntries(codes.map((code) => [code, verdict]));

describe("chargeVerdictOf", () => {
  it.each([
    ["the bank that issued the card", ISSUER_CODES],
    ["the buyer", BUYER_CODES],
  ])("takes every code of %s for a decline", (_name, codes) => {
    expect(verdictsOf(codes)).toEqual(allAre(codes, "DECLINED"));
  });

  it("takes a failure without a code for a decline", () => {
    expect(chargeVerdictOf(null)).toBe("DECLINED");
  });

  it.each([
    ["monobank and the merchant's settings", MERCHANT_CODES],
    ["the use of the API", API_CODES],
  ])("does not blame the card for a code of %s", (_name, codes) => {
    expect(verdictsOf(codes)).toEqual(allAre(codes, "NOT_BY_CARD"));
  });

  it.each([
    ["a code in no list", "999999"],
    ["a code we could not read", "UNREADABLE_CODE"],
    ["an empty code", ""],
  ])("does not blame the card for %s", (_name, code) => {
    expect(chargeVerdictOf(code)).toBe("NOT_BY_CARD");
  });

  it.each(["0051", "510", "5", " 51", "51 ", "51.0"])("does not read %j as the code 51", (code) => {
    expect(chargeVerdictOf(code)).toBe("NOT_BY_CARD");
  });
});
