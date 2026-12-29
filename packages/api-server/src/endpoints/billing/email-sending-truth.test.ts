import { type BillingEmailKind, type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  createOwedEmail,
  EMAIL_KINDS,
  GRACE_ENDS_AT,
  keysSentBy,
  PERIOD_ENDS_AT,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const LATER = after(PERIOD_ENDS_AT, 28 * MS_PER_DAY);
const HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Change = Prisma.SubscriptionUncheckedUpdateInput;

const PAID: Change = {
  status: "ACTIVE",
  autoRenew: true,
  graceEndsAt: null,
  nextChargeAt: null,
  canceledAt: null,
  endedAt: null,
  currentPeriodEnd: PERIOD_ENDS_AT,
};
const PAID_LATER: Change = { ...PAID, currentPeriodEnd: LATER };
const CANCELED: Change = {
  status: "CANCELED",
  canceledAt: PURCHASE_NOW,
  graceEndsAt: null,
  cardToken: null,
};
const NOTICED: Change = { autoRenew: false, cardToken: null, nextChargeAt: null };
const REFUNDED: Change = {
  status: "EXPIRED",
  endedAt: PURCHASE_NOW,
  currentPeriodEnd: PURCHASE_NOW,
  autoRenew: false,
  cardToken: null,
};
const NEXT_GRACE: Change = { graceEndsAt: after(GRACE_ENDS_AT, MS_PER_DAY) };

const ONE_OFF = { nextChargeAt: null };

type NoLongerTrue = [kind: BillingEmailKind, event: string, change: Change, facts?: object];

const NO_LONGER_TRUE: NoLongerTrue[] = [
  ["ACTIVE", "a cancel", CANCELED],
  ["ACTIVE", "a notice of a closed program", NOTICED],
  ["ACTIVE", "a full refund", REFUNDED, ONE_OFF],
  ["RENEWED", "a cancel", CANCELED],
  ["RENEWED", "a full refund", REFUNDED, ONE_OFF],
  ["CHARGE_FAILED", "a payment", PAID],
  ["CHARGE_FAILED", "a cancel", CANCELED],
  ["CHARGE_FAILED", "a notice of a closed program", NOTICED],
  ["CHARGE_FAILED", "the start of another grace", NEXT_GRACE],
  ["LAST_DAY", "a payment", PAID],
  ["LAST_DAY", "a cancel", CANCELED],
  ["LAST_DAY", "a notice of a closed program", NOTICED],
  ["LAST_DAY", "the start of another grace", NEXT_GRACE],
  ["CLOSED", "a new purchase", PAID],
  ["CANCELED", "a new purchase", PAID_LATER],
  ["CANCELED", "a payment that left it cancelled", { currentPeriodEnd: LATER }],
  ["ENDS_SOON", "an extension", { currentPeriodEnd: LATER }],
  ["ENDS_SOON", "a renewing payment", PAID_LATER],
  ["PROGRAM_CLOSED", "a new purchase", PAID_LATER],
  ["PROGRAM_CLOSED", "an extension that does not renew", { currentPeriodEnd: LATER }],
];

describe("an email that is no longer true", () => {
  it.each(NO_LONGER_TRUE)(
    "lapses unsent and without an error: %s after %s",
    async (kind, _event, change, facts = {}) => {
      const owed = await createOwedEmail(ids, kind, { facts: { ...facts } });
      const mail = createFakeEmail();

      await cleanupRaw.subscription.update({
        where: { id: owed.subscription.id },
        data: change,
      });
      await sendList(mail, createClock(PURCHASE_NOW));

      expect(await readEmail(owed)).toMatchObject({ outcome: "LAPSED", settledAt: PURCHASE_NOW });
      expect(mail.sent).toEqual([]);
      expect(errorEventsOf(observers)).toEqual([]);
      expect(observers.reports).toEqual([]);
    },
  );

  it("lapses without an error also when it was tried and its last moment has come", async () => {
    const owed = await createOwedEmail(ids, "CHARGE_FAILED", {
      email: { firstTriedAt: HOUR_AGO, triedAt: HOUR_AGO, attempts: 1, lapsesAt: PURCHASE_NOW },
    });
    const mail = createFakeEmail();

    await cleanupRaw.subscription.update({ where: { id: owed.subscription.id }, data: PAID });
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(await readEmail(owed)).toMatchObject({ outcome: "LAPSED" });
    expect(mail.sent).toEqual([]);
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each(EMAIL_KINDS)("lapses for a deleted athlete: %s", async (kind) => {
    const owed = await createOwedEmail(ids, kind);
    const mail = createFakeEmail();

    await cleanupRaw.user.update({
      where: { id: owed.buyer.id },
      data: { deletedAt: HOUR_AGO },
    });
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(await readEmail(owed)).toMatchObject({ outcome: "LAPSED" });
    expect(mail.sent).toEqual([]);
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

type StillTrue = [
  kind: BillingEmailKind,
  name: string,
  row: Parameters<typeof createOwedEmail>[2] & object,
];

const STILL_TRUE: StillTrue[] = [
  [
    "ACTIVE",
    "a one-off payment",
    { row: { autoRenew: false, cardToken: null }, facts: { nextChargeAt: null } },
  ],
  [
    "RENEWED",
    "a payment on a cancelled row",
    {
      row: { status: "CANCELED", canceledAt: HOUR_AGO, cardToken: null },
      facts: { nextChargeAt: null, isCanceled: true },
    },
  ],
  ["ACTIVE", "an access that lasts longer by now", { row: { currentPeriodEnd: LATER } }],
  [
    "CANCELED",
    "a cancel in the grace",
    {
      row: { currentPeriodEnd: HOUR_AGO },
      facts: { accessEndsAt: PURCHASE_NOW, isAccessOver: true },
    },
  ],
  [
    "CANCELED",
    "a cancel in the grace whose row the run has ended",
    {
      row: { status: "EXPIRED", endedAt: PURCHASE_NOW, currentPeriodEnd: HOUR_AGO },
      facts: { accessEndsAt: PURCHASE_NOW, isAccessOver: true },
    },
  ],
  [
    "PROGRAM_CLOSED",
    "a program closed in the grace",
    {
      row: { status: "PAST_DUE", currentPeriodEnd: HOUR_AGO, graceEndsAt: GRACE_ENDS_AT },
      facts: { accessEndsAt: GRACE_ENDS_AT, isInGrace: true },
    },
  ],
  [
    "PROGRAM_CLOSED",
    "a program found closed at the end",
    {
      row: { status: "EXPIRED", endedAt: HOUR_AGO, currentPeriodEnd: HOUR_AGO },
      facts: { accessEndsAt: HOUR_AGO, isAccessOver: true },
    },
  ],
];

describe("an email that is still true", () => {
  it.each(STILL_TRUE)("goes out: %s, %s", async (kind, _name, options) => {
    const owed = await createOwedEmail(ids, kind, options);
    const mail = createFakeEmail();

    await sendList(mail, createClock(PURCHASE_NOW));

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
    expect(await readEmail(owed)).toMatchObject({ outcome: "SENT" });
  });
});
