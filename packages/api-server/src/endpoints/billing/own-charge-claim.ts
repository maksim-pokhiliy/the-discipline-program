import { ConflictError, PaymentProcessingError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";
import { MS_PER_DAY } from "../../utils/date-helpers";

import { type OwnRetry, type OwnRetryRefusal, readOwnRetry } from "./own-charge-rules";
import {
  type ClaimedPurchase,
  insertClaim,
  lockAthletePurchases,
  sortInTheWay,
  START_LOCK_WAIT_MS,
} from "./purchase-claim";
import { readPurchasesInTheWay } from "./purchase-in-the-way";
import { lockSubscription } from "./subscription-now";

const CHARGE_LIFE_MS = MS_PER_DAY;
const CHARGE_OF_ATHLETE = { kind: "RENEWAL", autoRenew: true, startedBy: "ATHLETE" } as const;

export type OwnChargeClaim =
  | { kind: "claimed"; purchase: ClaimedPurchase; encryptedCard: string }
  | { kind: "waiting"; page: NonNullable<OwnRetry["waitingPage"]> }
  | ({ kind: "in-the-way" } & ReturnType<typeof sortInTheWay>);

type ClaimInput = { userId: string; productId: string; now: () => Date };

const refusalFor = (reason: OwnRetryRefusal): ConflictError =>
  new ConflictError("This card cannot be tried again", { reason });

const claimInTx = async (
  tx: TxClient,
  { userId, productId, now }: ClaimInput,
): Promise<OwnChargeClaim> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const claimedAt = now();
  const subscription = await lockSubscription(tx, userId, productId);
  const retry = subscription === null ? null : await readOwnRetry(tx, subscription, claimedAt);

  if (retry === null) {
    throw refusalFor("NOT_IN_GRACE");
  }

  const { offer, isBehindCharge, waitingPage, grace } = retry;

  if (isBehindCharge) {
    throw new PaymentProcessingError();
  }

  const { plans, product } = grace.renewed;

  if (waitingPage === null) {
    const inTheWay = await readPurchasesInTheWay(tx, userId, productId, plans, claimedAt);

    if (inTheWay.length > 0) {
      return { kind: "in-the-way", ...sortInTheWay(inTheWay) };
    }
  }

  if (offer.kind === "refused") {
    throw refusalFor(offer.reason);
  }

  if (waitingPage !== null) {
    return { kind: "waiting", page: waitingPage };
  }

  const terms = { ...offer.sold, ...CHARGE_OF_ATHLETE, productId };
  const purchase = await insertClaim(tx, userId, terms, claimedAt, CHARGE_LIFE_MS);

  return {
    kind: "claimed",
    purchase: { ...purchase, productTitle: product.title },
    encryptedCard: offer.encryptedCard,
  };
};

export const claimOwnCharge = (input: ClaimInput): Promise<OwnChargeClaim> =>
  withMappedErrors(
    prisma.$transaction((tx) => claimInTx(tx, input), TX_BUDGET_DEFAULT),
    "Purchase",
  );
