import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { readRow } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { cleanupOrderFixtures } from "../../test/order-fixtures";
import { keysSentBy, listEmailsOf } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createNewcomer,
  createOtherNewcomer,
  ENDS_AT,
  REMINDED_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after, type Subscriber } from "../../test/renewal-fixtures";
import { archiveProgram, runAt } from "../../test/upcoming-end-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Obstacle = {
  name: string;
  put: (subscriber: Subscriber) => Promise<() => Promise<void>>;
  kinds: string[];
  notices: number;
  failures: number;
  autoRenew: boolean;
};

const NOTHING_TO_TAKE_BACK = async (): Promise<void> => undefined;

const OBSTACLES: Obstacle[] = [
  {
    name: "that is told of",
    put: async () => NOTHING_TO_TAKE_BACK,
    kinds: ["PROGRAM_CLOSED"],
    notices: 1,
    failures: 0,
    autoRenew: false,
  },
  {
    name: "with a page in the way",
    put: async ({ stand }) => {
      await createInvoicedPurchase(stand, { autoRenew: true });

      return NOTHING_TO_TAKE_BACK;
    },
    kinds: [],
    notices: 0,
    failures: 0,
    autoRenew: true,
  },
  {
    name: "with a refused stop",
    put: async ({ subscription }) =>
      (await refuseWrites({ table: "app_subscriptions", column: "id", value: subscription.id }))
        .allow,
    kinds: [],
    notices: 0,
    failures: 1,
    autoRenew: true,
  },
];

describe("a run over two buyers without a password, one of a program closed for good", () => {
  it.each(OBSTACLES)("reminds only the other one: a program $name", async (obstacle) => {
    const closed = await createNewcomer(ids);
    const { stand } = closed;
    const open = await createOtherNewcomer(ids, stand);

    await archiveProgram(closed);
    stand.clock.set(REMINDED_AT);

    const takeBack = await obstacle.put(closed);

    try {
      const { notices, reminders } = await runAt(stand, REMINDED_AT);

      expect({
        open: await listOwedKinds(open.buyer.id),
        closed: await listOwedKinds(stand.buyer.id),
        notices,
        reminders,
        failures: observers.linesOf("billing.subscription.notice_failed").length,
      }).toEqual({
        open: [REMINDER],
        closed: obstacle.kinds,
        notices: obstacle.notices,
        reminders: 1,
        failures: obstacle.failures,
      });
    } finally {
      await takeBack();
    }

    expect(await readRow(stand)).toMatchObject({ autoRenew: obstacle.autoRenew });
  });
});

describe("a program closed for good after the first try of the reminder failed", () => {
  it("brings its own notice, and the reminder lapses", async () => {
    const subscriber = await createNewcomer(ids);
    const { stand, subscription } = subscriber;
    const mail = createFakeEmail();

    mail.answerNext(failedWith(500, "internal_server_error"));
    await runAt(stand, REMINDED_AT, mail);
    await archiveProgram(subscriber);
    await runAt(stand, after(REMINDED_AT, MS_PER_HOUR), mail);

    expect(keysSentBy(mail)).toEqual([
      reminderKeyOf(subscription.id, ENDS_AT),
      `program-closed:${subscription.id}:${ENDS_AT.toISOString()}`,
    ]);
    expect(
      (await listEmailsOf(stand.buyer.id)).map(({ kind, outcome }) => ({ kind, outcome })),
    ).toEqual([
      { kind: REMINDER, outcome: "LAPSED" },
      { kind: "PROGRAM_CLOSED", outcome: "SENT" },
    ]);
  });
});
