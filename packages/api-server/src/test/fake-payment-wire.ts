import type {
  PurchaseState,
  PurchaseStatus,
  StoredCard,
  StoredCardStatus,
} from "../infrastructure/payment/port";

const WIRE_STATUS: Record<PurchaseStatus, string> = {
  AWAITING_PAYMENT: "created",
  PROCESSING: "processing",
  HELD: "hold",
  SUCCEEDED: "success",
  FAILED: "failure",
  REFUNDED: "reversed",
  EXPIRED: "expired",
};

const WIRE_WALLET_STATUS: Record<StoredCardStatus, string> = {
  PENDING: "new",
  STORED: "created",
  FAILED: "failed",
};

const WIRE_CURRENCY: Record<PurchaseState["currency"], number> = { UAH: 980, USD: 840, EUR: 978 };

const toWallet = ({
  status,
  walletId,
  cardToken,
  maskedPan,
  paymentSystem,
}: StoredCard): Record<string, unknown> => ({
  status: WIRE_WALLET_STATUS[status],
  walletId,
  ...(cardToken === null ? {} : { cardToken }),
  ...(maskedPan === null ? {} : { maskedPan }),
  ...(paymentSystem === null ? {} : { paymentSystem }),
});

const toReturned = (
  { amountCents, modifiedAt, currency }: PurchaseState,
  returnedCents: number,
): Record<string, unknown> => ({
  finalAmount: amountCents - returnedCents,
  ...(returnedCents === 0
    ? {}
    : {
        cancelList: [
          {
            status: "success",
            amount: returnedCents,
            ccy: WIRE_CURRENCY[currency],
            createdDate: modifiedAt.toISOString(),
            modifiedDate: modifiedAt.toISOString(),
          },
        ],
      }),
});

export const toWireBody = (state: PurchaseState): Record<string, unknown> => ({
  invoiceId: state.providerRef,
  status: WIRE_STATUS[state.status],
  amount: state.amountCents,
  ccy: WIRE_CURRENCY[state.currency],
  ...(state.returnedCents === null ? {} : toReturned(state, state.returnedCents)),
  createdDate: state.createdAt.toISOString(),
  modifiedDate: state.modifiedAt.toISOString(),
  ...(state.reference === null ? {} : { reference: state.reference }),
  ...(state.failureCode === null ? {} : { errCode: state.failureCode }),
  ...(state.storedCard === null ? {} : { walletData: toWallet(state.storedCard) }),
});
