import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  isOpenAt,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { createSubscriberWithoutPassword, takePasswordAway } from "../../test/no-password-fixtures";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createSecondCover,
  createSubscriber,
  GRACE_MS,
  REPEAT_MS,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { runAt } from "../../test/upcoming-end-fixtures";

const LINE = "billing.renewal.no_password";
const THREE_DAYS_ON = after(PURCHASE_NOW, 3 * MS_PER_DAY);

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createPaying = async (
  options: Parameters<typeof createSubscriberWithoutPassword>[1] = {},
): Promise<Subscriber> => {
  const subscriber = await createSubscriberWithoutPassword(ids, options);

  payCharges(subscriber.stand);

  return subscriber;
};

const createOfCoach = async (): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids);

  payCharges(subscriber.stand);
  await takePasswordAway(subscriber.stand.buyer.id, { isNameFromPurchase: false });

  return subscriber;
};

const DUE: [name: string, create: () => Promise<Subscriber>, canBuyAgain: boolean][] = [
  ["a stored card, at the instant of the end", () => createPaying(), true],
  [
    "a stored card, hours after the end",
    () => createPaying({ endsAt: after(PURCHASE_NOW, -5 * MS_PER_HOUR) }),
    true,
  ],
  ["no card", () => createPaying({ subscription: { cardToken: null } }), true],
  ["an account that a coach made", createOfCoach, true],
  [
    "a program that is off sale",
    async () => {
      const subscriber = await createPaying();

      await cleanupRaw.product.update({
        where: { id: subscriber.stand.onSale.product.id },
        data: { isActive: false },
      });

      return subscriber;
    },
    false,
  ],
  [
    "a purchase that holds no terms to renew by",
    async () => {
      const subscriber = await createPaying();

      await cleanupRaw.purchase.update({
        where: { id: subscriber.purchase.id },
        data: { autoRenew: false },
      });

      return subscriber;
    },
    true,
  ],
];

describe("a renewal that falls due on an account without a password", () => {
  it.each(DUE)(
    "stops for good and asks the bank for nothing: %s",
    async (_name, create, canBuyAgain) => {
      const { stand, subscription } = await create();
      const { id, currentPeriodStart, currentPeriodEnd } = subscription;
      const { charges } = await runOf(stand);

      expect(stand.payment.calls).toEqual([]);
      expect(await listRenewals(stand)).toEqual([]);
      expect(await readRow(stand)).toMatchObject({
        status: "EXPIRED",
        endedAt: currentPeriodEnd,
        autoRenew: false,
        cardToken: null,
        nextChargeAt: null,
        currentPeriodStart,
        currentPeriodEnd,
      });
      expect(await listOwedEmails(stand.buyer.id)).toEqual([
        {
          kind: "NO_PASSWORD",
          eventKey: `no-password:${id}:${currentPeriodEnd.toISOString()}`,
          facts: {
            productTitle: stand.onSale.product.title,
            accessEndsAt: currentPeriodEnd,
            isInGrace: false,
            isAccessOver: true,
            canBuyAgain,
          },
          createdAt: PURCHASE_NOW,
          lapsesAt: THREE_DAYS_ON,
        },
      ]);
      expect(charges).toEqual({
        done: 1,
        failed: 0,
        stoppedBy: null,
        paid: 0,
        declined: 0,
        notTaken: 0,
        unanswered: 0,
        notCharged: 1,
      });
    },
  );

  it("is told in the log once, by the athlete and the program alone", async () => {
    const { stand } = await createPaying();

    await runOf(stand);

    expect(observers.linesOf(LINE)).toEqual([
      {
        level: "info",
        message: LINE,
        data: { userId: stand.buyer.id, productId: stand.onSale.product.id },
      },
    ]);
    expect(observers.reports).toEqual([]);
  });

  it("brings one letter in the same run, which leads to the programs of the site", async () => {
    const { stand } = await createPaying();
    const mail = createFakeEmail();
    const { title } = stand.onSale.product;

    await runOf(stand, mail);

    expect(mail.sent).toMatchObject([
      { to: { email: stand.buyer.email }, email: { subject: `Not renewed: ${title}` } },
    ]);

    const text = mail.sent[0]?.email.text ?? "";
    const told = [
      `Your subscription to ${title} did not renew, because your account had no password when the paid period ended. We did not take any money for a new period.`,
      "Your access ended on 10 March 2027.",
      "To come back, buy it again on the site.",
      "http://localhost:3001/storefront?lang=en",
    ];

    expect(told.filter((sentence) => !text.includes(sentence))).toEqual([]);
    expect(text).not.toContain("/athlete/profile");
  });

  it("is over after one run: those that follow find nothing to do and send nothing", async () => {
    const { stand } = await createPaying();
    const mail = createFakeEmail();

    await runOf(stand, mail);

    const stopped = await readRow(stand);
    const later = await runHourly(stand, 30, mail);

    expect(stopped).toMatchObject({ status: "EXPIRED", autoRenew: false });
    expect(await readRow(stand)).toEqual(stopped);
    expect(stand.payment.calls).toEqual([]);
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["NO_PASSWORD"]);
    expect(mail.sent).toHaveLength(1);
    expect(later.every(({ charges }) => charges.done === 0)).toBe(true);
    expect(observers.linesOf(LINE)).toHaveLength(1);
  });

  it("leaves the program that another subscription of his covers to that one", async () => {
    const { stand, subscription } = await createPaying();
    const cover = await createSecondCover(ids, stand);

    await runOf(stand);

    const enrollments = await cleanupRaw.planEnrollment.findMany({
      where: { athleteId: stand.buyer.id },
    });

    expect(await readRow(stand)).toMatchObject({ id: subscription.id, status: "EXPIRED" });
    expect(enrollments.map(({ subscriptionId, deletedAt }) => [subscriptionId, deletedAt])).toEqual(
      [[cover.subscription.id, null]],
    );
  });
});

describe("a renewal in the grace on an account without a password", () => {
  it("stops, and the access lasts until the end of the grace", async () => {
    const { stand, subscription } = await createPaying({ form: "in-grace" });
    const mail = createFakeEmail();
    const graceEndsAt = after(PURCHASE_NOW, GRACE_MS - REPEAT_MS);

    await runOf(stand, mail);

    const row = await readRow(stand);

    expect(stand.payment.calls).toEqual([]);
    expect(await listRenewals(stand)).toEqual([]);
    expect(row).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt,
      autoRenew: false,
      cardToken: null,
      nextChargeAt: null,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
    });
    expect(isOpenAt(row, after(graceEndsAt, -1))).toBe(true);
    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        kind: "NO_PASSWORD",
        eventKey: `no-password:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`,
        facts: {
          accessEndsAt: graceEndsAt,
          isInGrace: true,
          isAccessOver: false,
          canBuyAgain: true,
        },
        lapsesAt: THREE_DAYS_ON,
      },
    ]);
    expect(mail.sent.map(({ email }) => email.text)).toEqual([
      expect.stringContaining("Your access lasts until 11 March 2027, 14:00 Kyiv time."),
    ]);
  });

  it("ends with the grace, and no second letter tells of it", async () => {
    const { stand } = await createPaying({ form: "in-grace" });
    const mail = createFakeEmail();
    const graceEndsAt = after(PURCHASE_NOW, GRACE_MS - REPEAT_MS);

    await runOf(stand, mail);
    await runAt(stand, graceEndsAt, mail);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["NO_PASSWORD"]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: graceEndsAt });
    expect(mail.sent).toHaveLength(1);
    expect(stand.payment.calls).toEqual([]);
  });

  it("owes a letter that stands until the end of the access when that is later than three days", async () => {
    const graceEndsAt = after(PURCHASE_NOW, 5 * MS_PER_DAY);
    const { stand } = await createPaying({ form: "in-grace", subscription: { graceEndsAt } });

    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "NO_PASSWORD", facts: { accessEndsAt: graceEndsAt }, lapsesAt: graceEndsAt },
    ]);
  });
});

describe("a row that monobank does not serve", () => {
  it.each(["FREE", "MANUAL"] as const)("is no matter of a password: %s", async (provider) => {
    const subscription = { provider, cardToken: null };
    const without = await createPaying({ subscription });
    const withOne = await createSubscriber(ids, { subscription });

    await runOf(without.stand);
    await runOf(withOne.stand);

    const [row, sameWithPassword] = [await readRow(without.stand), await readRow(withOne.stand)];

    expect(row).toEqual({
      ...sameWithPassword,
      id: row.id,
      userId: row.userId,
      productId: row.productId,
      priceId: row.priceId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    expect(await listOwedKinds(without.stand.buyer.id)).toEqual([]);
    expect(without.stand.payment.calls).toEqual([]);
    expect(observers.linesOf(LINE)).toEqual([]);
  });
});
