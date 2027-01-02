import { type BillingEmail } from "@prisma/client";
import { expect, vi } from "vitest";

import { type BillingOrderApi, createBillingOrderApi } from "../endpoints/billing/order";
import { remindOfEnds } from "../endpoints/billing/upcoming-ends";
import { iamInviteTokenApi } from "../endpoints/iam/invite-token";

import { type BillingFixtureIds } from "./billing-helpers";
import { createNeighbour } from "./billing-run-fixtures";
import { createFakeEmail, type FakeEmail } from "./fake-email";
import { createSubscriberWithoutPassword, takePasswordAway } from "./no-password-fixtures";
import { createInvitingCoach } from "./order-fixtures";
import { linkIn } from "./order-flows";
import { listEmailsOf } from "./owed-email-fixtures";
import { type AppliedPurchase } from "./payment-fixtures";
import { type PurchaseStand } from "./purchase-stand";
import { after, createRenewingSubscription, type Subscriber } from "./renewal-fixtures";
import { createProductOnSale } from "./storefront-fixtures";
import { IN_ELEVEN_DAYS, NOTICE_MS, runAt } from "./upcoming-end-fixtures";

export const REMINDER = "PASSWORD_REMINDER";
export const ENDS_AT = IN_ELEVEN_DAYS;
export const REMINDED_AT = after(ENDS_AT, -NOTICE_MS);

const ENDING = { form: "running", endsAt: ENDS_AT } as const;

export const reminderKeyOf = (subscriptionId: string, endsAt: Date): string =>
  `password-reminder:${subscriptionId}:${endsAt.toISOString()}`;

export const createNewcomer = (
  ids: BillingFixtureIds,
  options: Parameters<typeof createSubscriberWithoutPassword>[1] = {},
): Promise<Subscriber> => createSubscriberWithoutPassword(ids, { ...ENDING, ...options });

export const createOtherNewcomer = async (
  ids: BillingFixtureIds,
  stand: PurchaseStand,
  endsAt = ENDS_AT,
): Promise<PurchaseStand> => {
  const other = await createNeighbour(ids, stand, { ...ENDING, endsAt });

  await takePasswordAway(other.buyer.id);

  return other;
};

export const addSubscription = async (
  ids: BillingFixtureIds,
  base: PurchaseStand,
  endsAt: Date,
): Promise<AppliedPurchase & { stand: PurchaseStand }> => {
  const stand = { ...base, onSale: await createProductOnSale(ids) };

  return { ...(await createRenewingSubscription(stand, { ...ENDING, endsAt })), stand };
};

export const listReminders = async (userId: string): Promise<BillingEmail[]> =>
  (await listEmailsOf(userId)).filter(({ kind }) => kind === REMINDER);

export const listReminderKeys = async (userId: string): Promise<string[]> =>
  (await listReminders(userId)).map(({ eventKey }) => eventKey);

export const oweReminder = async (
  { clock }: Pick<PurchaseStand, "clock">,
  instant = REMINDED_AT,
): Promise<void> => {
  clock.set(instant);

  expect(await remindOfEnds(instant), "the reminders that the run owed").toBe(1);
};

export const receiveReminder = async (
  stand: PurchaseStand,
  instant = REMINDED_AT,
  mail: FakeEmail = createFakeEmail(),
): Promise<string> => {
  const before = mail.sent.length;

  await runAt(stand, instant, mail);

  const letters = mail.sent.slice(before);

  expect(
    letters.map(({ idempotencyKey }) => idempotencyKey),
    "the letters that the run sent",
  ).toEqual([expect.stringMatching(/^password-reminder:/)]);

  return linkIn({ text: letters[0]?.email.text ?? "" });
};

export const atInstant = async <T>(now: Date, work: () => Promise<T>): Promise<T> => {
  vi.useFakeTimers({ toFake: ["Date"], now });

  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
};

export const inviteByCoach = async (
  ids: BillingFixtureIds,
  { buyer, clock }: Pick<PurchaseStand, "buyer" | "clock">,
): Promise<void> => {
  const { id: createdByAdminId } = await createInvitingCoach(ids);

  await iamInviteTokenApi.issue({ userId: buyer.id, createdByAdminId, now: clock.now() });
};

export const ordersOf = ({
  payment,
  clock,
}: Pick<PurchaseStand, "payment" | "clock">): BillingOrderApi =>
  createBillingOrderApi({
    getPayment: () => payment.port,
    now: clock.now,
    wait: async (ms) => clock.advance(ms),
  });
