import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { readRow } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { createAppliedPayment, createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";
import {
  archiveProgram,
  changeProduct,
  createBoughtDays,
  IN_ELEVEN_DAYS,
  NOTICE_MS,
  type ProgramChange,
  runAt,
} from "../../test/upcoming-end-fixtures";

const PERIOD_ENDS_AT = IN_ELEVEN_DAYS;
const REMINDED_AT = after(PERIOD_ENDS_AT, -NOTICE_MS);
const RENEWS_NO_MORE = { autoRenew: false, cardToken: null };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createOneOff = ({ subscription, ...options }: RenewingOptions = {}): Promise<Subscriber> =>
  createSubscriber(ids, {
    form: "running",
    endsAt: PERIOD_ENDS_AT,
    subscription: { ...RENEWS_NO_MORE, ...subscription },
    ...options,
  });

const keyOf = (subscriptionId: string, endsAt: Date): string =>
  `ends-soon:${subscriptionId}:${endsAt.toISOString()}`;

describe("the reminder of a one-off period", () => {
  it("is owed and sent once by the first run of its last three days", async () => {
    const { stand, subscription } = await createOneOff();
    const mail = createFakeEmail();
    const reminders: number[] = [];

    for (const instant of [
      after(REMINDED_AT, -1),
      REMINDED_AT,
      after(REMINDED_AT, MS_PER_HOUR),
      after(PERIOD_ENDS_AT, -MS_PER_HOUR),
      PERIOD_ENDS_AT,
    ]) {
      reminders.push((await runAt(stand, instant, mail)).reminders);
    }

    expect(await listOwedEmails(stand.buyer.id)).toEqual([
      {
        eventKey: keyOf(subscription.id, PERIOD_ENDS_AT),
        kind: "ENDS_SOON",
        facts: {
          productTitle: stand.onSale.product.title,
          accessEndsAt: PERIOD_ENDS_AT,
          canBuyAgain: true,
        },
        createdAt: REMINDED_AT,
        lapsesAt: PERIOD_ENDS_AT,
      },
    ]);
    expect(reminders).toEqual([0, 1, 0, 0, 0]);
    expect(mail.sent.map(({ email }) => email.subject)).toEqual([
      `Ending on 21 March 2027: ${stand.onSale.product.title}`,
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
  });

  it("comes with the first run there is when that is an hour before the end", async () => {
    const { stand } = await createOneOff();
    const lastHour = after(PERIOD_ENDS_AT, -MS_PER_HOUR);

    await runAt(stand, lastHour);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "ENDS_SOON", createdAt: lastHour, lapsesAt: PERIOD_ENDS_AT },
    ]);
  });

  it.each<[string, ProgramChange]>([
    ["the product is off sale", changeProduct({ isActive: false })],
    ["the product is deleted", changeProduct({ deletedAt: PURCHASE_NOW })],
    ["its program is archived", archiveProgram],
  ])("says that it cannot be bought again: %s", async (_name, change) => {
    const subscriber = await createOneOff();
    const { stand } = subscriber;

    await change(subscriber);
    await runAt(stand, REMINDED_AT);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        kind: "ENDS_SOON",
        facts: { productTitle: stand.onSale.product.title, canBuyAgain: false },
      },
    ]);
  });

  it("comes again before the new end when the period was extended", async () => {
    const { stand, subscription } = await createOneOff();

    await runAt(stand, REMINDED_AT);
    stand.clock.advance(MS_PER_DAY);

    const page = await createInvoicedPurchase(stand, { kind: "EXTENSION" });

    payInvoice(page.invoice, stand.clock.now());
    await settleByMessage(stand, page);

    const { currentPeriodEnd } = await readRow(stand);

    await runAt(stand, after(PERIOD_ENDS_AT, -MS_PER_HOUR));
    await runAt(stand, after(currentPeriodEnd, -NOTICE_MS));

    expect((await listOwedEmails(stand.buyer.id)).map(({ eventKey }) => eventKey)).toEqual([
      keyOf(subscription.id, PERIOD_ENDS_AT),
      `active:${page.purchase.id}`,
      keyOf(subscription.id, currentPeriodEnd),
    ]);
  });
});

const remindOfDays = async (base: PurchaseStand, days: number, startsAt: Date, endsAt: Date) => {
  const { stand } = await createBoughtDays(ids, base, {
    days,
    startsAt,
    endsAt,
    isRenewing: false,
  });

  for (const hoursLeft of [72, 71, 1]) {
    await runAt(stand, after(endsAt, -hoursLeft * MS_PER_HOUR));
  }

  return listOwedKinds(stand.buyer.id);
};

const extendByDays = async (days: number) => {
  const { stand, subscription } = await createOneOff();
  const endsAt = after(PERIOD_ENDS_AT, days * MS_PER_DAY);

  await createAppliedPayment(
    stand,
    subscription.id,
    { paidAt: PURCHASE_NOW, periodStart: PERIOD_ENDS_AT, periodEnd: endsAt },
    { kind: "EXTENSION", periodCount: days, periodUnit: "DAY", deliveredAt: PURCHASE_NOW },
  );
  await cleanupRaw.subscription.update({
    where: { id: subscription.id },
    data: { currentPeriodEnd: endsAt },
  });
  await runAt(stand, after(endsAt, -MS_PER_DAY));

  return listOwedKinds(stand.buyer.id);
};

describe("the reminder and the length of the bought period", () => {
  it("is left out for three days and comes for four", async () => {
    const base = await createPurchaseStand(ids);
    const startsAt = after(PURCHASE_NOW, MS_PER_DAY);

    expect({
      one: await remindOfDays(base, 1, startsAt, after(startsAt, MS_PER_DAY)),
      three: await remindOfDays(base, 3, startsAt, after(startsAt, 3 * MS_PER_DAY)),
      four: await remindOfDays(base, 4, startsAt, after(startsAt, 4 * MS_PER_DAY)),
    }).toEqual({ one: [], three: [], four: ["ENDS_SOON"] });
  });

  it("is left out for three days that the autumn change of the clock makes longer", async () => {
    const base = await createPurchaseStand(ids);
    const startsAt = new Date("2027-10-30T07:00:00.000Z");

    expect({
      three: await remindOfDays(base, 3, startsAt, new Date("2027-11-02T08:00:00.000Z")),
      four: await remindOfDays(base, 4, startsAt, new Date("2027-11-03T08:00:00.000Z")),
    }).toEqual({ three: [], four: ["ENDS_SOON"] });
  });

  it("counts the last bought period and not the whole of an extended row", async () => {
    expect({ two: await extendByDays(2), four: await extendByDays(4) }).toEqual({
      two: [],
      four: ["ENDS_SOON"],
    });
  });
});

const lookAt = async (options: RenewingOptions, prepare?: ProgramChange) => {
  const subscriber = await createOneOff(options);
  const { stand } = subscriber;

  await prepare?.(subscriber);

  const { reminders } = await runAt(stand, REMINDED_AT);

  return { reminders, kinds: await listOwedKinds(stand.buyer.id) };
};

const deleteAthlete: ProgramChange = ({ stand }) =>
  cleanupRaw.user.update({
    where: { id: stand.buyer.id },
    data: { deletedAt: after(PURCHASE_NOW, -MS_PER_DAY) },
  });

describe("a period that ends without a reminder", () => {
  it("is that of a cancelled, a renewing, a free and a manual row and of a deleted athlete", async () => {
    const silent = { reminders: 0, kinds: [] };

    expect({
      cancelled: await lookAt({ form: "cancelled" }),
      renewing: await lookAt({ subscription: { autoRenew: true } }),
      free: await lookAt({ subscription: { provider: "FREE" } }),
      manual: await lookAt({ subscription: { provider: "MANUAL" } }),
      deleted: await lookAt({}, deleteAthlete),
      oneOff: await lookAt({}),
    }).toEqual({
      cancelled: silent,
      renewing: silent,
      free: silent,
      manual: silent,
      deleted: silent,
      oneOff: { reminders: 1, kinds: ["ENDS_SOON"] },
    });
  });

  it("is that of a program told closed, in the same run and in the later ones", async () => {
    const subscriber = await createSubscriber(ids, { form: "running", endsAt: PERIOD_ENDS_AT });
    const { stand } = subscriber;

    await archiveProgram(subscriber);

    const told = await runAt(stand, REMINDED_AT);
    const later = await runAt(stand, after(REMINDED_AT, MS_PER_HOUR));

    expect([told, later]).toMatchObject([
      { notices: 1, reminders: 0 },
      { notices: 0, reminders: 0 },
    ]);
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["PROGRAM_CLOSED"]);
  });
});
