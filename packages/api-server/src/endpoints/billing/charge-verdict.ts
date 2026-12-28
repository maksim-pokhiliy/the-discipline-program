const ISSUER_CODES = [
  6, 40, 41, 50, 51, 52, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 68, 71, 72, 75, 80, 81, 83, 1034,
  1035, 1045, 1064, 1080, 1165, 1193, 1200, 1405, 1406, 1408, 1413, 1419, 1421, 1422, 1425, 1428,
  1429, 1458, 8004,
];
const BUYER_CODES = [1014, 8001, 8002];

const DECLINE_CODES: ReadonlySet<string> = new Set([...ISSUER_CODES, ...BUYER_CODES].map(String));

export const chargeVerdictOf = (failureCode: string | null): "DECLINED" | "NOT_BY_CARD" =>
  failureCode === null || DECLINE_CODES.has(failureCode) ? "DECLINED" : "NOT_BY_CARD";
