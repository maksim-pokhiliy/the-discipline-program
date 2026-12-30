import { type BillingProvider, type Subscription } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { Currency } from "@repo/contracts/common";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createNeighbour, readRow } from "../../test/billing-run-fixtures";
import { createGate, untilBlockedOrSettled } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_DAY, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createSubscriber } from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { type BillingEmailEvent, oweEmail } from "./owed-email";

const ACCESS_ENDS_AT = after(PURCHASE_NOW, 28 * MS_PER_DAY);
const MARK = after(PURCHASE_NOW, 5 * MS_PER_DAY);
const UNDO = new Error("undo the event");
const NOT_SOLD_BY_MONOBANK: BillingProvider[] = ["FREE", "MANUAL"];

const eventOf = (
  amountCents = 120_000,
  purchaseId = "synthetic-purchase-id",
): BillingEmailEvent => ({
  kind: "ACTIVE",
  purchaseId,
  facts: {
    amountCents,
    currency: Currency.UAH,
    accessEndsAt: ACCESS_ENDS_AT,
    nextChargeAt: null,
    isCanceled: false,
  },
});

const ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

const owe = (subscription: Subscription, event = eventOf()): Promise<void> =>
  prisma.$transaction((tx) => oweEmail(tx, subscription, event, PURCHASE_NOW));

const startHeld = (subscription: Subscription, isUndone: boolean) => {
  const gate = createGate();
  const transaction = prisma.$transaction(async (tx) => {
    await oweEmail(tx, subscription, eventOf(1_000), PURCHASE_NOW);
    await gate.pass();

    if (isUndone) {
      throw UNDO;
    }
  });

  return { gate, transaction };
};

describe("one event told twice", () => {
  it("in one transaction leaves the first row, and the transaction goes on", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    await prisma.$transaction(async (tx) => {
      await oweEmail(tx, subscription, eventOf(1_000), PURCHASE_NOW);
      await oweEmail(tx, subscription, eventOf(2_000), PURCHASE_NOW);
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { nextChargeAt: MARK },
      });
    });

    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ facts: { amountCents: 1_000 } }]);
    expect(await readSubscription(subscription.id)).toMatchObject({ nextChargeAt: MARK });
  });

  it.each([
    { isUndone: false, amountCents: 1_000 },
    { isUndone: true, amountCents: 2_000 },
  ])(
    "in two transactions at once leaves one row, and the second goes on (first undone: $isUndone)",
    async ({ isUndone, amountCents }) => {
      const { stand, subscription } = await createSubscriber(ids);
      const { gate, transaction } = startHeld(subscription, isUndone);

      await Promise.race([gate.reached, transaction]);

      const second = owe(subscription, eventOf(2_000));
      const way = await untilBlockedOrSettled("app_billing_emails", second);

      gate.open();

      const ends = await Promise.allSettled([transaction, second]);

      expect(way).toBe("blocked");
      expect(ends.map(({ status }) => status)).toEqual([
        isUndone ? "rejected" : "fulfilled",
        "fulfilled",
      ]);
      expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ facts: { amountCents } }]);
    },
  );
});

describe("an event that is undone", () => {
  it("leaves no email", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    await expect(
      prisma.$transaction(async (tx) => {
        await oweEmail(tx, subscription, eventOf(), PURCHASE_NOW);
        expect(await tx.billingEmail.count({ where: { subscriptionId: subscription.id } })).toBe(1);

        throw UNDO;
      }),
    ).rejects.toBe(UNDO);
    expect(await listEmailsOf(stand.buyer.id)).toEqual([]);
  });
});

describe("facts that cannot be read back", () => {
  it("do not undo the event", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    await owe(subscription, eventOf(1_000.5));

    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ kind: "ACTIVE" }]);
  });
});

describe("an event that nobody is told of", () => {
  it.each(NOT_SOLD_BY_MONOBANK)("is one of a %s subscription", async (provider) => {
    const { stand, subscription } = await createSubscriber(ids, { subscription: { provider } });

    await owe(subscription);

    expect(await listEmailsOf(stand.buyer.id)).toEqual([]);
  });

  it("is one of a deleted athlete, while his neighbour is told", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const neighbour = await createNeighbour(ids, stand);

    await cleanupRaw.user.update({
      where: { id: stand.buyer.id },
      data: { deletedAt: PURCHASE_NOW },
    });
    await owe(subscription);
    await owe(await readRow(neighbour), eventOf(1_000, "another-purchase-id"));

    expect(await listEmailsOf(stand.buyer.id)).toEqual([]);
    expect(await listEmailsOf(neighbour.buyer.id)).toHaveLength(1);
  });
});
