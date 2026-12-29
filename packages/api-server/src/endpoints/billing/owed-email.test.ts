import { afterEach, describe, expect, it } from "vitest";

import { Currency } from "@repo/contracts/common";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { textOf } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createSubscriber } from "../../test/renewal-fixtures";

import { type BillingEmailEvent, oweEmail } from "./owed-email";
import {
  canceledFactsSchema,
  chargeFailedFactsSchema,
  closedFactsSchema,
  endsSoonFactsSchema,
  lastDayFactsSchema,
  paidFactsSchema,
  programClosedFactsSchema,
} from "./owed-email-facts";

const THREE_DAYS_ON = after(PURCHASE_NOW, 3 * MS_PER_DAY);
const FAR = after(PURCHASE_NOW, 28 * MS_PER_DAY);
const NEAR = after(PURCHASE_NOW, 30 * MS_PER_HOUR);
const GRACE_ENDS_AT = after(PURCHASE_NOW, 2 * MS_PER_DAY);
const REPEAT_AT = after(PURCHASE_NOW, MS_PER_DAY);
const PERIOD_END = after(PURCHASE_NOW, -MS_PER_HOUR);
const PURCHASE_ID = "synthetic-purchase-id";

const paid = (accessEndsAt: Date, nextChargeAt: Date | null = accessEndsAt) => ({
  amountCents: 120_050,
  currency: Currency.UAH,
  accessEndsAt,
  nextChargeAt,
  isCanceled: false,
});

type Expected = [
  name: string,
  event: BillingEmailEvent,
  key: (subscriptionId: string) => string,
  lapsesAt: Date,
  schema: { parse: (value: unknown) => unknown },
];

const EVENTS: Expected[] = [
  [
    "active, a long access",
    { kind: "ACTIVE", purchaseId: PURCHASE_ID, facts: paid(FAR) },
    () => `active:${PURCHASE_ID}`,
    THREE_DAYS_ON,
    paidFactsSchema,
  ],
  [
    "active, an access of thirty hours without a next charge",
    { kind: "ACTIVE", purchaseId: PURCHASE_ID, facts: paid(NEAR, null) },
    () => `active:${PURCHASE_ID}`,
    NEAR,
    paidFactsSchema,
  ],
  [
    "renewed, a long access",
    { kind: "RENEWED", purchaseId: PURCHASE_ID, facts: paid(FAR) },
    () => `renewed:${PURCHASE_ID}`,
    THREE_DAYS_ON,
    paidFactsSchema,
  ],
  [
    "renewed, an access of thirty hours",
    { kind: "RENEWED", purchaseId: PURCHASE_ID, facts: paid(NEAR) },
    () => `renewed:${PURCHASE_ID}`,
    NEAR,
    paidFactsSchema,
  ],
  [
    "charge failed",
    {
      kind: "CHARGE_FAILED",
      graceEndsAt: GRACE_ENDS_AT,
      facts: { graceEndsAt: GRACE_ENDS_AT, repeatAt: REPEAT_AT, hasCard: true },
    },
    (id) => `charge-failed:${id}:${GRACE_ENDS_AT.toISOString()}`,
    REPEAT_AT,
    chargeFailedFactsSchema,
  ],
  [
    "last day",
    {
      kind: "LAST_DAY",
      graceEndsAt: GRACE_ENDS_AT,
      facts: { graceEndsAt: GRACE_ENDS_AT, hasCard: true, hasRetryLeft: false },
    },
    (id) => `last-day:${id}:${GRACE_ENDS_AT.toISOString()}`,
    GRACE_ENDS_AT,
    lastDayFactsSchema,
  ],
  [
    "closed",
    {
      kind: "CLOSED",
      graceEndsAt: PURCHASE_NOW,
      facts: { graceEndsAt: PURCHASE_NOW, canBuyAgain: true },
    },
    (id) => `closed:${id}:${PURCHASE_NOW.toISOString()}`,
    THREE_DAYS_ON,
    closedFactsSchema,
  ],
  [
    "canceled in the grace",
    {
      kind: "CANCELED",
      periodEnd: PERIOD_END,
      facts: { accessEndsAt: PURCHASE_NOW, isAccessOver: true },
    },
    (id) => `canceled:${id}:${PERIOD_END.toISOString()}`,
    THREE_DAYS_ON,
    canceledFactsSchema,
  ],
  [
    "ends soon",
    { kind: "ENDS_SOON", periodEnd: NEAR, facts: { accessEndsAt: NEAR, canBuyAgain: false } },
    (id) => `ends-soon:${id}:${NEAR.toISOString()}`,
    NEAR,
    endsSoonFactsSchema,
  ],
  [
    "program closed, an end within three days",
    {
      kind: "PROGRAM_CLOSED",
      periodEnd: NEAR,
      facts: { accessEndsAt: NEAR, isInGrace: false, isAccessOver: false },
    },
    (id) => `program-closed:${id}:${NEAR.toISOString()}`,
    THREE_DAYS_ON,
    programClosedFactsSchema,
  ],
  [
    "program closed, an end after three days",
    {
      kind: "PROGRAM_CLOSED",
      periodEnd: FAR,
      facts: { accessEndsAt: FAR, isInGrace: false, isAccessOver: false },
    },
    (id) => `program-closed:${id}:${FAR.toISOString()}`,
    FAR,
    programClosedFactsSchema,
  ],
];

const ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("an email that is owed", () => {
  it.each(EVENTS)(
    "is one row with its key, its facts and its end: %s",
    async (_name, event, toKey, lapsesAt, schema) => {
      const { stand, subscription } = await createSubscriber(ids);

      await prisma.$transaction((tx) => oweEmail(tx, subscription, event, PURCHASE_NOW));

      const rows = await listEmailsOf(stand.buyer.id);
      const facts = { ...event.facts, productTitle: stand.onSale.product.title };

      expect(rows).toMatchObject([
        {
          eventKey: toKey(subscription.id),
          kind: event.kind,
          subscriptionId: subscription.id,
          createdAt: PURCHASE_NOW,
          lapsesAt,
          firstTriedAt: null,
          triedAt: null,
          attempts: 0,
          settledAt: null,
          outcome: null,
          failureCode: null,
        },
      ]);
      expect(schema.parse(rows[0]?.facts)).toEqual(facts);
      expect(Object.keys(rows[0]?.facts ?? {}).sort()).toEqual(Object.keys(facts).sort());
    },
  );

  it("holds no address, no name, no card and no invoice of the athlete", async () => {
    const { stand, subscription, purchase } = await createSubscriber(ids);

    for (const [, event] of EVENTS) {
      await prisma.$transaction((tx) => oweEmail(tx, subscription, event, PURCHASE_NOW));
    }

    const told = textOf(await listEmailsOf(stand.buyer.id));
    const { email, name } = stand.buyer;

    expect(told).toContain("charge-failed:");
    expect(
      [email, name, CARD_TOKEN, subscription.cardToken, purchase.providerRef].filter(
        (secret) => secret === null || told.includes(secret),
      ),
    ).toEqual([]);
  });

  it("names a product that was deleted", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const { id, title } = stand.onSale.product;

    await cleanupRaw.product.update({ where: { id }, data: { deletedAt: PURCHASE_NOW } });
    await prisma.$transaction((tx) =>
      oweEmail(
        tx,
        subscription,
        { kind: "ACTIVE", purchaseId: PURCHASE_ID, facts: paid(FAR) },
        PURCHASE_NOW,
      ),
    );

    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ facts: { productTitle: title } }]);
  });
});
