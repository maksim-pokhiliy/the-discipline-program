import { type Purchase } from "@prisma/client";

import { prisma } from "../../db/client";
import { TX_BUDGET_LONG } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";

import { throwServerError } from "./billing-report";
import { lockAthletePurchases, movePurchaseIn, PAYMENT_LOCK_WAIT_MS } from "./purchase-claim";

export type ChargeRecord = Pick<Purchase, "id" | "userId" | "productId">;

export type ChargeMove = {
  stage: "CLOSED" | "UNCONFIRMED";
  failureCode: string;
  providerRef?: string | null;
};

type MovedCharge = Pick<Purchase, "createdAt" | "startedBy"> & { wasTold: boolean };

export const writeUnderLock = async <Written>(
  userId: string,
  write: (tx: TxClient) => Promise<Written>,
): Promise<Written> => {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);

      return write(tx);
    }, TX_BUDGET_LONG);
  } catch (error) {
    return throwServerError(error, "Renewal");
  }
};

export const moveCharge = async (
  tx: TxClient,
  id: string,
  { stage, failureCode, ...held }: ChargeMove,
): Promise<MovedCharge | null> => {
  const {
    createdAt,
    startedBy,
    failureCode: toldCode,
  } = await findOrThrow(
    tx.purchase.findUnique({
      where: { id },
      select: { createdAt: true, startedBy: true, failureCode: true },
    }),
    "Purchase",
  );
  const isMoved =
    (await movePurchaseIn(tx, id, { from: "CLAIMED", ...held, to: { stage, failureCode } })) ||
    (stage === "CLOSED" &&
      (await movePurchaseIn(tx, id, {
        from: "UNCONFIRMED",
        ...held,
        to: { stage, failureCode },
      })));

  return isMoved ? { createdAt, startedBy, wasTold: toldCode !== null } : null;
};
