import { type Role, type User } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlot,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createInvitingCoach,
  createLink,
  createOrderStand,
  deleteAccount,
  fourWeeksAfter,
  listLinksOf,
  listLiveLinksOf,
  listPurchasesFor,
  newEmail,
  type OrderStand,
  readAccount,
  readOrder,
  setPassword,
} from "../../test/order-fixtures";
import { openOrder, payOrder, tellOrder } from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import {
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const NOT_ATHLETE = "billing.order.not_athlete";
const INCOMPLETE = "billing.delivery.incomplete";
const STAFF_ROLES: Role[] = ["COACH", "HEAD_COACH", "ADMIN"];

const ids = createBillingFixtureIds();

let slot: HeadCoachSlot | undefined;
let observers: BillingObservers;

beforeAll(async () => {
  slot = await takeHeadCoachSlot();
});

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

afterAll(async () => {
  if (slot !== undefined) {
    await releaseHeadCoachSlot(slot);
  }
});

const expectPaidOn = async (stand: OrderStand, orderId: string, { id }: User): Promise<void> => {
  expect(await listPurchasesFor(stand)).toMatchObject([
    { id: orderId, userId: id, stage: "PAID", kind: "NEW" },
  ]);
  expect(await listTransactions(id)).toHaveLength(1);
  expect(await readSubscriptionTo(id, stand.onSale)).toMatchObject({
    status: "ACTIVE",
    currentPeriodEnd: fourWeeksAfter(stand.clock.now()),
  });
};

describe("a payment for an address that has got an account since the start", () => {
  it("lands on the account a coach invited, which keeps its name, and brings the letter with a link", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = await openOrder(stand, { email, name: "The Typed Name" });
    const coach = await createInvitingCoach(ids);
    const invited = await createAccount(ids, { email, name: "The Invited Name" });
    const { link } = await createLink(invited.id, {
      createdAt: after(stand.clock.now(), -MS_PER_HOUR),
      createdByAdminId: coach.id,
    });

    await payOrder(stand, opened);

    await expectPaidOn(stand, opened.order.id, invited);
    expect(await readAccount(email)).toMatchObject({
      id: invited.id,
      name: "The Invited Name",
      role: "ATHLETE",
      password: null,
    });
    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "PAID",
      purchaseId: opened.order.id,
      isAccountOpened: false,
    });

    const live = await listLiveLinksOf(invited.id);

    expect(live).toMatchObject([{ createdByAdminId: null }]);
    expect(live.map(({ id }) => id)).not.toContain(link.id);
  });

  it("lands on the account that has a password by then, and brings today's letter without a link", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = await openOrder(stand, { email });
    const holder = await createHolder(ids, { email });

    await payOrder(stand, opened);

    await expectPaidOn(stand, opened.order.id, holder);
    expect(await readOrder(opened.order.id)).toMatchObject({
      stage: "PAID",
      isAccountOpened: false,
    });
    expect(await listOwedEmails(holder.id)).toMatchObject([
      { kind: "ACTIVE", eventKey: `active:${opened.order.id}` },
    ]);
    expect(await listLinksOf(holder.id)).toEqual([]);
  });

  it("lands on an athlete who set his password between the start and the payment", async () => {
    const stand = await createOrderStand(ids);
    const athlete = await createAccount(ids);
    const opened = await openOrder(stand, { email: athlete.email });

    await setPassword(athlete.id);
    await payOrder(stand, opened);

    await expectPaidOn(stand, opened.order.id, athlete);
    expect(await listLinksOf(athlete.id)).toEqual([]);
  });
});

describe("a payment for an account that is no athlete by then", () => {
  it.each(STAFF_ROLES)(
    "gives it the purchase and the period and is reported once: %s with a password",
    async (role) => {
      const stand = await createOrderStand(ids);
      const email = newEmail();
      const opened = await openOrder(stand, { email });
      const staff = await createHolder(ids, { email, role });

      await payOrder(stand, opened);
      await tellOrder(stand, opened);

      await expectPaidOn(stand, opened.order.id, staff);
      expect(observers.linesOf(NOT_ATHLETE)).toHaveLength(1);
      expect(await readAccount(email)).toMatchObject({ id: staff.id, role });
      expect(await listLinksOf(staff.id)).toEqual([]);
    },
  );

  it("brings the letter with a link to a coach without a password", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const opened = await openOrder(stand, { email });
    const coach = await createAccount(ids, { email, role: "COACH" });

    await payOrder(stand, opened);

    await expectPaidOn(stand, opened.order.id, coach);
    expect(observers.linesOf(NOT_ATHLETE)).toHaveLength(1);
    expect(await listOwedEmails(coach.id)).toMatchObject([
      { eventKey: `active:${opened.order.id}` },
    ]);
    expect(await listLiveLinksOf(coach.id)).toMatchObject([{ createdByAdminId: null }]);
  });
});

describe("a payment for an account deleted since the start", () => {
  it("opens a new account when the deletion has freed the address", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const deleted = await createAccount(ids, { email, name: "The Deleted Name" });
    const opened = await openOrder(stand, { email, name: "The New Name" });

    await deleteAccount(deleted, stand.clock.now());
    await payOrder(stand, opened);

    const account = await readAccount(email);

    expect(account).toMatchObject({ name: "The New Name", role: "ATHLETE", deletedAt: null });
    expect(account.id).not.toBe(deleted.id);
    await expectPaidOn(stand, opened.order.id, account);
    expect(await readOrder(opened.order.id)).toMatchObject({ isAccountOpened: true });
  });

  it("records the money and the period, without a card, a program or a letter, when it still holds the address", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();
    const deleted = await createAccount(ids, { email });
    const opened = await openOrder(stand, { email, autoRenew: true });

    await cleanupRaw.user.update({
      where: { id: deleted.id },
      data: { deletedAt: stand.clock.now() },
    });
    await payOrder(stand, opened);

    expect(await listPurchasesFor(stand)).toMatchObject([
      { id: opened.order.id, userId: deleted.id, stage: "PAID" },
    ]);
    expect(await listTransactions(deleted.id)).toMatchObject([
      { status: "SUCCEEDED", periodStart: stand.clock.now() },
    ]);
    expect(await readSubscriptionTo(deleted.id, stand.onSale)).toMatchObject({
      currentPeriodEnd: fourWeeksAfter(stand.clock.now()),
      autoRenew: false,
      cardToken: null,
    });
    expect(await listLiveEnrollments(deleted.id)).toEqual([]);
    expect(await listOwedEmails(deleted.id)).toEqual([]);
    expect(await listLinksOf(deleted.id)).toEqual([]);
    expect(observers.linesOf(INCOMPLETE)).toHaveLength(1);
    expect(textOf([observers.linesOf(INCOMPLETE), observers.reports])).toContain("ATHLETE_DELETED");
  });
});
