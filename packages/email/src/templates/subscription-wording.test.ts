import { describe, expect, it } from "vitest";

import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  closedWording,
  endsSoonWording,
  lastDayWording,
  programClosedWording,
  renewedWording,
  type SubscriptionWording,
} from "./subscription-wording";

const productTitle = "Strength Block";
const ENDS_AT = new Date("2027-04-07T11:05:00.000Z");
const NEXT_CHARGE_AT = new Date("2027-04-08T11:05:00.000Z");
const GRACE_ENDS_AT = new Date("2027-03-12T12:05:00.000Z");
const REPEAT_AT = new Date("2027-03-11T12:05:00.000Z");

const PAID = {
  productTitle,
  amountCents: 120_000,
  currency: "UAH",
  accessEndsAt: ENDS_AT,
  nextChargeAt: null,
  isCanceled: false,
};
const FAILED = { productTitle, graceEndsAt: GRACE_ENDS_AT, repeatAt: REPEAT_AT };
const LAST_DAY = { productTitle, graceEndsAt: GRACE_ENDS_AT };
const ENDING = { productTitle, accessEndsAt: ENDS_AT };
const PROGRAM_CLOSED = {
  productTitle,
  accessEndsAt: ENDS_AT,
  isInGrace: false,
  isAccessOver: false,
};

type Variant = [
  name: string,
  write: () => SubscriptionWording,
  subject: string,
  paragraphs: string[],
];

const PAID_VARIANTS: Variant[] = [
  [
    "active, renews",
    () => activeWording({ ...PAID, nextChargeAt: NEXT_CHARGE_AT }),
    "Payment received: Strength Block",
    [
      "We received your payment of 1,200 UAH for Strength Block.",
      "Your access lasts until 7 April 2027. It renews by itself, and the next charge is on 8 April 2027.",
    ],
  ],
  [
    "active, does not renew",
    () => activeWording(PAID),
    "Payment received: Strength Block",
    [
      "We received your payment of 1,200 UAH for Strength Block.",
      "Your access lasts until 7 April 2027. It does not renew by itself.",
    ],
  ],
  [
    "active, a cancelled row",
    () => activeWording({ ...PAID, isCanceled: true }),
    "Payment received: Strength Block",
    [
      "We received your payment of 1,200 UAH for Strength Block.",
      "Your access lasts until 7 April 2027. Your subscription stays cancelled, so there will be no further charge.",
    ],
  ],
  [
    "renewed, renews",
    () => renewedWording({ ...PAID, nextChargeAt: NEXT_CHARGE_AT }),
    "Renewed: Strength Block",
    [
      "We charged 1,200 UAH to your card for Strength Block.",
      "Your access now lasts until 7 April 2027. The next charge is on 8 April 2027.",
    ],
  ],
  [
    "renewed, a cancelled row",
    () => renewedWording({ ...PAID, isCanceled: true }),
    "Renewed: Strength Block",
    [
      "We charged 1,200 UAH to your card for Strength Block.",
      "Your access now lasts until 7 April 2027. Your subscription stays cancelled, so there will be no further charge.",
    ],
  ],
  [
    "renewed, the renewal turned off without a cancel",
    () => renewedWording(PAID),
    "Renewed: Strength Block",
    [
      "We charged 1,200 UAH to your card for Strength Block.",
      "Your access now lasts until 7 April 2027. There will be no further charge.",
    ],
  ],
];

const UNPAID_VARIANTS: Variant[] = [
  [
    "charge failed, a card",
    () => chargeFailedWording({ ...FAILED, hasCard: true }),
    "Payment failed: Strength Block",
    [
      "We could not charge your card for Strength Block.",
      "Your access stays open until 12 March 2027, 14:05 Kyiv time. We will try the same card once more after 11 March 2027, 14:05 Kyiv time.",
      "To keep your access, open your profile and try the card again, or pay with a new one.",
    ],
  ],
  [
    "charge failed, no card",
    () => chargeFailedWording({ ...FAILED, hasCard: false }),
    "Payment failed: Strength Block",
    [
      "We could not take the payment for Strength Block, because we have no card for it.",
      "Your access stays open until 12 March 2027, 14:05 Kyiv time.",
      "To keep your access, open your profile and pay with a new card.",
    ],
  ],
  [
    "last day, a card and a retry left",
    () => lastDayWording({ ...LAST_DAY, hasCard: true, hasRetryLeft: true }),
    "Your access is about to close: Strength Block",
    [
      "We tried your card again for Strength Block, and the payment did not go through.",
      "Your access closes on 12 March 2027, 14:05 Kyiv time. We will not charge this card again on our own.",
      "To keep your access, open your profile and try the card again, or pay with a new one.",
    ],
  ],
  [
    "last day, a card and no retry left",
    () => lastDayWording({ ...LAST_DAY, hasCard: true, hasRetryLeft: false }),
    "Your access is about to close: Strength Block",
    [
      "We tried your card again for Strength Block, and the payment did not go through.",
      "Your access closes on 12 March 2027, 14:05 Kyiv time. We will not charge this card again on our own.",
      "To keep your access, open your profile and pay with a new card.",
    ],
  ],
  [
    "last day, no card",
    () => lastDayWording({ ...LAST_DAY, hasCard: false, hasRetryLeft: false }),
    "Your access is about to close: Strength Block",
    [
      "We still have no card for Strength Block.",
      "Your access closes on 12 March 2027, 14:05 Kyiv time.",
      "To keep your access, open your profile and pay with a new card.",
    ],
  ],
];

const CLOSING_VARIANTS: Variant[] = [
  [
    "closed, can be bought again",
    () => closedWording({ productTitle, canBuyAgain: true }),
    "Your access is closed: Strength Block",
    [
      "We did not receive the payment for Strength Block, so your access is closed.",
      "To come back, open your profile and buy it again.",
    ],
  ],
  [
    "closed, cannot be bought again",
    () => closedWording({ productTitle, canBuyAgain: false }),
    "Your access is closed: Strength Block",
    [
      "We did not receive the payment for Strength Block, so your access is closed.",
      "It is not on sale now.",
    ],
  ],
  [
    "canceled, before the end",
    () => canceledWording({ ...ENDING, isAccessOver: false }),
    "Cancelled: Strength Block",
    [
      "You cancelled Strength Block. There will be no further charge.",
      "Your access lasts until 7 April 2027.",
    ],
  ],
  [
    "canceled, in the grace",
    () => canceledWording({ ...ENDING, isAccessOver: true }),
    "Cancelled: Strength Block",
    [
      "You cancelled Strength Block. There will be no further charge.",
      "Your access ended when you cancelled.",
    ],
  ],
  [
    "ends soon, can be bought again",
    () => endsSoonWording({ ...ENDING, canBuyAgain: true }),
    "Ending on 7 April 2027: Strength Block",
    [
      "Your access to Strength Block ends on 7 April 2027. It does not renew by itself.",
      "To continue, open your profile and pay for the next period.",
    ],
  ],
  [
    "ends soon, cannot be bought again",
    () => endsSoonWording({ ...ENDING, canBuyAgain: false }),
    "Ending on 7 April 2027: Strength Block",
    ["Your access to Strength Block ends on 7 April 2027. It does not renew by itself."],
  ],
  [
    "program closed, before the end",
    () => programClosedWording(PROGRAM_CLOSED),
    "No more renewals: Strength Block",
    [
      "Strength Block is no longer available to you, so your subscription will not renew. There will be no further charge.",
      "Your access lasts until 7 April 2027.",
    ],
  ],
  [
    "program closed, in the grace",
    () => programClosedWording({ ...PROGRAM_CLOSED, isInGrace: true, accessEndsAt: GRACE_ENDS_AT }),
    "No more renewals: Strength Block",
    [
      "Strength Block is no longer available to you, so your subscription will not renew. There will be no further charge.",
      "Your access lasts until 12 March 2027, 14:05 Kyiv time.",
    ],
  ],
  [
    "program closed, the access is over",
    () => programClosedWording({ ...PROGRAM_CLOSED, isAccessOver: true }),
    "No more renewals: Strength Block",
    [
      "Strength Block is no longer available to you, so your subscription will not renew. There will be no further charge.",
      "Your access has ended.",
    ],
  ],
];

describe("the words of an email about a subscription", () => {
  it.each([...PAID_VARIANTS, ...UNPAID_VARIANTS, ...CLOSING_VARIANTS])(
    "are the approved ones: %s",
    (_name, write, subject, paragraphs) => {
      expect(write()).toEqual({ subject, paragraphs });
    },
  );
});
