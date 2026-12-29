import { type Purchase, type PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  type RowForm,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";
import { createProductOnSale, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const END_WITH_THE_PERIOD = new Date("2027-04-14T11:00:00.000Z");

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const ENDED_AFTER_A_CANCEL = {
  canceledAt: new Date("2027-03-02T12:00:00.000Z"),
  endedAt: new Date("2027-03-03T12:00:00.000Z"),
};

const createCancelled = (form: RowForm, isRenewing = true): Promise<Subscriber> =>
  createSubscriber(ids, {
    form,
    subscription: {
      autoRenew: isRenewing,
      ...(form === "expired" ? ENDED_AFTER_A_CANCEL : {}),
    },
  });

type RecordKind = "a purchase" | "a charge";

const createRecord = (
  stand: PurchaseStand,
  kind: RecordKind,
  stage: PurchaseStage,
): Promise<Purchase> =>
  kind === "a charge"
    ? createRenewalRecord(stand, { stage, ageMs: MS_PER_MINUTE })
    : createInvoicedPurchase(stand, { stage, autoRenew: true, kind: "EXTENSION" }).then(
        ({ purchase }) => purchase,
      );

const COMING_PAYMENTS: [kind: RecordKind, stage: PurchaseStage][] = [
  ["a purchase", "CLAIMED"],
  ["a purchase", "OPEN"],
  ["a purchase", "UNCONFIRMED"],
  ["a charge", "CLAIMED"],
  ["a charge", "UNCONFIRMED"],
];

const MOVED_CASES = (["cancelled", "expired"] as const).flatMap((form) =>
  COMING_PAYMENTS.map(([kind, stage]) => ({ form, kind, stage })),
);

describe("a second cancel while an auto-renewing payment may be coming", () => {
  it.each(MOVED_CASES)(
    "moves the date of the cancel: $form row, $kind in $stage",
    async ({ form, kind, stage }) => {
      const cancelled = await createCancelled(form);

      await createRecord(cancelled.stand, kind, stage);
      await cancel(cancelled);

      expect(cancelled.subscription.canceledAt).toEqual(expect.any(Date));
      expect(await readSubscription(cancelled.subscription.id)).toMatchObject({
        canceledAt: cancelled.stand.clock.now(),
      });
    },
  );

  it.each([
    ["that renewed before", true],
    ["that did not renew before", false],
  ])("keeps a row %s cancelled when the payment is applied", async (_name, isRenewing) => {
    const cancelled = await createCancelled("cancelled", isRenewing);
    const { stand, subscription } = cancelled;
    const open = await createInvoicedPurchase(stand, { autoRenew: true, kind: "EXTENSION" });

    payInvoice(open.invoice, stand.clock.now(), storedCardOf(stand.buyer.id));
    stand.clock.advance(MS_PER_MINUTE);

    const secondCancel = stand.clock.now();

    await cancel(cancelled);
    await settleByMessage(stand, open);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "CANCELED",
      autoRenew: isRenewing,
      canceledAt: secondCancel,
      currentPeriodEnd: END_WITH_THE_PERIOD,
      cardToken: null,
    });
  });

  it("does not stop a payment that is made after it", async () => {
    const cancelled = await createCancelled("cancelled");
    const { stand, subscription } = cancelled;
    const open = await createInvoicedPurchase(stand, { autoRenew: true, kind: "EXTENSION" });

    await cancel(cancelled);
    payInvoice(open.invoice, after(stand.clock.now(), 1), storedCardOf(stand.buyer.id));
    stand.clock.advance(MS_PER_MINUTE);
    await settleByMessage(stand, open);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      canceledAt: null,
      currentPeriodEnd: END_WITH_THE_PERIOD,
      cardToken: expect.any(String),
    });
  });
});

const NOTHING_COMES: [name: string, prepare: (stand: PurchaseStand) => Promise<unknown>][] = [
  ["nothing was started", async () => undefined],
  ["a one-off page is open", (stand) => createInvoicedPurchase(stand)],
  [
    "an auto-renewing page was closed",
    (stand) => createInvoicedPurchase(stand, { autoRenew: true, stage: "CLOSED" }),
  ],
  ["a charge was refused", (stand) => createRenewalRecord(stand, { stage: "CLOSED" })],
  [
    "an auto-renewing page of another product is open",
    async (stand) =>
      createInvoicedPurchase(
        { ...stand, onSale: await createProductOnSale(ids) },
        { autoRenew: true },
      ),
  ],
];

const KEPT_CASES = (["cancelled", "expired"] as const).flatMap((form) =>
  NOTHING_COMES.map(([name, prepare]) => ({ form, name, prepare })),
);

describe("a second cancel when no auto-renewing payment is coming", () => {
  it.each(KEPT_CASES)("writes nothing: $form row, $name", async ({ form, prepare }) => {
    const cancelled = await createCancelled(form);
    const { stand, subscription } = cancelled;

    await prepare(stand);
    stand.clock.advance(MS_PER_HOUR);
    await cancel(cancelled);

    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});
