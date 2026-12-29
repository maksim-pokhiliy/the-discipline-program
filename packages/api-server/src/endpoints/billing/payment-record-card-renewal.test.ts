import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { payInvoice } from "../../test/fake-payment";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  type InvoicedPurchase,
  storedCardOf,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createPaidRenewal,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { readSubscription } from "../../test/storefront-fixtures";

import { decryptCardToken } from "./card-token-cipher";

const LATER_CARD_TOKEN = "synthetic-card-token-02";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const showCard = async (
  stand: PurchaseStand,
  paid: InvoicedPurchase,
  cardToken = CARD_TOKEN,
): Promise<void> => {
  paid.invoice.facts = {
    ...paid.invoice.facts,
    storedCard: storedCardOf(stand.buyer.id, cardToken),
  };
  await settleByRead(stand, paid);
};

const readCard = async ({ stand, subscription }: Subscriber): Promise<string | null> => {
  const { cardToken } = await readSubscription(subscription.id);

  return cardToken === null ? null : decryptCardToken(cardToken, stand.buyer.id);
};

const renewedSince = async ({ stand, subscription }: Subscriber): Promise<void> => {
  stand.clock.advance(MS_PER_HOUR);
  await createPaidRenewal(stand, subscription.id, {
    paidAt: after(PERIOD_END, MS_PER_MINUTE),
    periodStart: PERIOD_END,
    periodEnd: NEXT_PERIOD_END,
  });
};

const nothingSince = async (): Promise<void> => undefined;

const WITHOUT_CARD: RenewingOptions = { subscription: { cardToken: null } };

const FILLED_CASES: [
  name: string,
  options: RenewingOptions,
  meanwhile: (subscriber: Subscriber) => Promise<void>,
][] = [
  ["while the row is in its grace", { ...WITHOUT_CARD, form: "in-grace" }, nothingSince],
  [
    "after a renewal was paid since",
    {
      subscription: {
        cardToken: null,
        currentPeriodStart: PERIOD_END,
        currentPeriodEnd: NEXT_PERIOD_END,
      },
    },
    renewedSince,
  ],
];

describe("a card that the invoice of an auto-renewing purchase shows later", () => {
  it.each(FILLED_CASES)("fills a row without one %s", async (_name, options, meanwhile) => {
    const subscriber = await createSubscriber(ids, options);

    await meanwhile(subscriber);
    await showCard(subscriber.stand, subscriber);

    expect(await readCard(subscriber)).toBe(CARD_TOKEN);
  });

  it("does not replace the card of a row in its grace", async () => {
    const subscriber = await createSubscriber(ids, { form: "in-grace" });

    await showCard(subscriber.stand, subscriber, LATER_CARD_TOKEN);

    expect(await readSubscription(subscriber.subscription.id)).toMatchObject({
      status: "PAST_DUE",
      cardToken: subscriber.subscription.cardToken,
    });
  });
});

describe("an auto-renewing purchase paid in the grace whose invoice shows no card", () => {
  it("leaves the row renewing without a card until a later read shows it", async () => {
    const subscriber = await createSubscriber(ids, { form: "in-grace" });
    const { stand, subscription } = subscriber;
    const paid = await createInvoicedPurchase(stand, { kind: "PAY_NOW", autoRenew: true });

    payInvoice(paid.invoice, stand.clock.now());
    await settleByRead(stand, paid);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: null,
    });

    await showCard(stand, paid);

    expect(await readCard(subscriber)).toBe(CARD_TOKEN);
  });
});
