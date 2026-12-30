import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  CONFIGURATION_REFUSALS,
  DECLINED_BY_BANK,
  declineCharges,
  failCharges,
  OUTAGES,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createInvoicedRenewal,
  createSubscriber,
  GRACE_MS,
  REPEAT_MS,
} from "../../test/renewal-fixtures";
import { settleByMessage, settleByRead } from "../../test/settlement-doors";

import { SUBSCRIPTION_GRACE_DAYS } from "./subscription-state-machine";

const NOT_THE_CARDS_FAULT = "9999";
const GRACE_HOURS = SUBSCRIPTION_GRACE_DAYS * 24;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const challengeCharges = ({ payment }: PurchaseStand): void => {
  payment.hooks.onCharge = async () => ({ challengeUrl: "https://bank.example.test/3ds" });
};

const declineInItsCall = async (stand: PurchaseStand): Promise<void> => {
  declineCharges(stand);
  await runOf(stand);
};

const createDeclinedCharge = async (stand: PurchaseStand) => {
  const charge = await createInvoicedRenewal(stand);

  stand.clock.advance(MS_PER_HOUR);
  failInvoice(charge.invoice, stand.clock.now(), DECLINED_BY_BANK);

  return charge;
};

type DeclineCase = {
  name: string;
  hasCard: boolean;
  decline: (stand: PurchaseStand) => Promise<unknown>;
};

const DECLINES: DeclineCase[] = [
  { name: "the bank declines in the call", hasCard: true, decline: declineInItsCall },
  {
    name: "the bank asks for 3-D Secure",
    hasCard: true,
    decline: async (stand) => {
      challengeCharges(stand);
      await runOf(stand);
    },
  },
  {
    name: "a message tells of the decline",
    hasCard: true,
    decline: async (stand) => settleByMessage(stand, await createDeclinedCharge(stand)),
  },
  {
    name: "a question finds the decline",
    hasCard: true,
    decline: async (stand) => {
      await createDeclinedCharge(stand);
      await runOf(stand);
    },
  },
  { name: "the row has no card", hasCard: false, decline: runOf },
];

describe("the email of a charge that failed", () => {
  it.each(DECLINES)(
    "tells the end of the grace and the hour of the repeat once: $name",
    async ({ hasCard, decline }) => {
      const { stand, subscription } = await createSubscriber(
        ids,
        hasCard ? {} : { subscription: { cardToken: null } },
      );

      await decline(stand);

      const declinedAt = stand.clock.now();
      const graceEndsAt = after(declinedAt, GRACE_MS);
      const repeatAt = after(declinedAt, REPEAT_MS);

      expect(await listOwedEmails(stand.buyer.id)).toEqual([
        {
          eventKey: `charge-failed:${subscription.id}:${graceEndsAt.toISOString()}`,
          kind: "CHARGE_FAILED",
          facts: { productTitle: stand.onSale.product.title, graceEndsAt, repeatAt, hasCard },
          createdAt: declinedAt,
          lapsesAt: repeatAt,
        },
      ]);
      expect(await readRow(stand)).toMatchObject({ graceEndsAt, nextChargeAt: repeatAt });
    },
  );
});

const CLOCK_CHANGES = [
  {
    change: "the spring change",
    declinedAt: new Date("2027-03-27T12:00:00.000Z"),
    accessEnd: "29 March 2027, 15:00 Kyiv time",
    repeatAfter: "28 March 2027, 15:00 Kyiv time",
  },
  {
    change: "the autumn change",
    declinedAt: new Date("2027-10-30T12:00:00.000Z"),
    accessEnd: "1 November 2027, 14:00 Kyiv time",
    repeatAfter: "31 October 2027, 14:00 Kyiv time",
  },
];

describe("a grace over a change of the clock", () => {
  it.each(CLOCK_CHANGES)(
    "is told by both of its emails with the hours of the wall clock: $change",
    async ({ declinedAt, accessEnd, repeatAfter }) => {
      const { stand } = await createSubscriber(ids, { endsAt: declinedAt });
      const mail = createFakeEmail();

      stand.clock.set(declinedAt);
      declineCharges(stand);
      await runOf(stand, mail);
      stand.clock.advance(REPEAT_MS);
      await runOf(stand, mail);

      expect(mail.sent.map(({ email }) => email.text)).toEqual([
        expect.stringContaining(
          `Your access stays open for ${GRACE_HOURS} hours until ${accessEnd}. We will try the same card once more after ${repeatAfter}.`,
        ),
        expect.stringContaining(`Your access closes on ${accessEnd}.`),
      ]);
    },
  );
});

const failWith =
  (toError: (typeof OUTAGES)[number][1]) =>
  async (stand: PurchaseStand): Promise<void> => {
    failCharges(stand, await toError());
  };

const FAULTS = [...OUTAGES, ...CONFIGURATION_REFUSALS].map(([name, toError]) => ({
  name,
  arrange: failWith(toError),
}));

const NO_DECLINES = [
  ...FAULTS,
  {
    name: "a code that does not blame the card",
    arrange: async (stand: PurchaseStand) => declineCharges(stand, NOT_THE_CARDS_FAULT),
  },
];

describe("a charge that failed for another reason than the card", () => {
  it.each(NO_DECLINES)(
    "is not told of, and the decline that follows is: $name",
    async ({ arrange }) => {
      const { stand } = await createSubscriber(ids);

      await arrange(stand);
      await runOf(stand);

      const afterTheFault = await listOwedKinds(stand.buyer.id);

      stand.payment.hooks.beforeCharge = undefined;
      stand.clock.advance(MS_PER_DAY);
      await declineInItsCall(stand);

      expect({ afterTheFault, afterTheDecline: await listOwedEmails(stand.buyer.id) }).toEqual({
        afterTheFault: [],
        afterTheDecline: [
          expect.objectContaining({
            kind: "CHARGE_FAILED",
            facts: expect.objectContaining({ graceEndsAt: after(stand.clock.now(), GRACE_MS) }),
          }),
        ],
      });
    },
  );
});

describe("a decline of a period that was paid meanwhile", () => {
  it("is not told of, only the payment is", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createDeclinedCharge(stand);
    const page = await createInvoicedPurchase(stand, { kind: "PAY_NOW", autoRenew: true });

    payInvoice(page.invoice, stand.clock.now());
    await settleByMessage(stand, page);
    await settleByMessage(stand, charge);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["ACTIVE"]);
  });
});

describe("one decline met more than once", () => {
  it("by a message and a question at once is told of once", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createDeclinedCharge(stand);
    const held = await holdAthleteLock(stand.buyer.id);
    const settling = [settleByMessage(stand, charge), settleByRead(stand, charge)];

    try {
      await untilAllWait(settling, "pg_advisory_xact_lock");
    } finally {
      await held.commit();
      await Promise.allSettled(settling);
    }

    await Promise.all(settling);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CHARGE_FAILED"]);
  });

  it("by its message again and by the runs that follow is told of once", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createDeclinedCharge(stand);

    await settleByMessage(stand, charge);
    stand.clock.advance(MS_PER_HOUR);
    await settleByMessage(stand, charge);
    await runHourly(stand, 2);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CHARGE_FAILED"]);
  });
});

describe("a decline that the database refuses to write", () => {
  it.each([
    ["at the subscription", "app_subscriptions", "id"],
    ["at its email", "app_billing_emails", "subscriptionId"],
  ] as const)(
    "is written whole by the next run and told of once: %s",
    async (_n, table, column) => {
      const { stand, subscription } = await createSubscriber(ids);

      await createDeclinedCharge(stand);

      const refusal = await refuseWrites({ table, column, value: subscription.id });

      try {
        await runOf(stand);
        expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", graceEndsAt: null });
      } finally {
        await refusal.allow();
      }

      stand.clock.advance(MS_PER_HOUR);
      await runOf(stand);

      const graceEndsAt = after(stand.clock.now(), GRACE_MS);

      expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
        { kind: "CHARGE_FAILED", facts: { graceEndsAt } },
      ]);
      expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", graceEndsAt });
    },
  );
});
