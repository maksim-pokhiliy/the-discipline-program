import { type Purchase } from "@prisma/client";

const ISSUER_CODES = [
  6, 40, 41, 50, 51, 52, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 68, 71, 72, 75, 80, 81, 83, 1034,
  1035, 1045, 1064, 1080, 1165, 1193, 1200, 1405, 1406, 1408, 1413, 1419, 1421, 1422, 1425, 1428,
  1429, 1458, 8004,
];
const BUYER_CODES = [1014, 8001, 8002];

export const NO_CODE = "NO_CODE";
export const CHALLENGE = "CHALLENGE";
export const CHALLENGE_OVER = "CHALLENGE_OVER";

const DECLINED_WITHOUT_A_BANK_CODE: ReadonlySet<string> = new Set([
  NO_CODE,
  CHALLENGE,
  CHALLENGE_OVER,
]);

const DECLINE_CODES: ReadonlySet<string> = new Set([...ISSUER_CODES, ...BUYER_CODES].map(String));

export type ChargeEnd = "PAID" | "DECLINED" | "NOT_TAKEN" | "UNANSWERED";

export const chargeVerdictOf = (failureCode: string | null): "DECLINED" | "NOT_BY_CARD" =>
  failureCode === null || DECLINE_CODES.has(failureCode) ? "DECLINED" : "NOT_BY_CARD";

export const chargeEndOf = ({
  stage,
  deliveredAt,
  failureCode,
}: Pick<Purchase, "stage" | "deliveredAt" | "failureCode">): ChargeEnd => {
  if (stage === "PAID" || deliveredAt !== null) {
    return "PAID";
  }

  if (stage !== "CLOSED") {
    return "UNANSWERED";
  }

  const isDeclined =
    failureCode === null ||
    DECLINED_WITHOUT_A_BANK_CODE.has(failureCode) ||
    chargeVerdictOf(failureCode) === "DECLINED";

  return isDeclined ? "DECLINED" : "NOT_TAKEN";
};
