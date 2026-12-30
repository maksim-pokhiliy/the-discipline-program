import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createUnansweredCharge,
  DECLINED_BY_BANK,
  declineCharges,
  errorOfReply,
  failCharges,
  listRenewals,
  OUTAGES,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createRenewalRecord,
  createSubscriber,
  REPEAT_MS,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

import { MAX_OWN_ATTEMPTS } from "./own-charge-rules";

const NOT_THE_CARDS_FAULT = "9999";
const TIME_LEFT_AT_THE_REPEAT_MS = MS_PER_DAY;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createAtTheRepeat = async (cardToken?: null) => {
  const { stand, subscription } = await createSubscriber(ids, {
    form: "in-grace",
    ...(cardToken === null ? { subscription: { cardToken } } : {}),
  });

  return {
    stand,
    subscriptionId: subscription.id,
    graceEndsAt: after(stand.clock.now(), TIME_LEFT_AT_THE_REPEAT_MS),
  };
};

const challengeCharges = ({ payment }: PurchaseStand): void => {
  payment.hooks.onCharge = async () => ({ challengeUrl: "https://bank.example.test/3ds" });
};

describe("the email of the last day", () => {
  it.each([
    ["is declined by the card", declineCharges],
    ["meets a demand of 3-D Secure", challengeCharges],
  ])("is owed once when the automatic repeat %s", async (_name, arrange) => {
    const { stand, subscriptionId, graceEndsAt } = await createAtTheRepeat();

    arrange(stand);
    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toEqual([
      {
        eventKey: `last-day:${subscriptionId}:${graceEndsAt.toISOString()}`,
        kind: "LAST_DAY",
        facts: {
          productTitle: stand.onSale.product.title,
          graceEndsAt,
          hasCard: true,
          hasRetryLeft: true,
        },
        createdAt: stand.clock.now(),
        lapsesAt: graceEndsAt,
      },
    ]);
    expect(await listRenewals(stand)).toMatchObject([{ startedBy: "RUN", stage: "CLOSED" }]);
  });

  it("is owed once when the automatic repeat finds no card", async () => {
    const { stand, subscriptionId, graceEndsAt } = await createAtTheRepeat(null);

    await runOf(stand);
    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        eventKey: `last-day:${subscriptionId}:${graceEndsAt.toISOString()}`,
        kind: "LAST_DAY",
        facts: { graceEndsAt, hasCard: false },
        lapsesAt: graceEndsAt,
      },
    ]);
    expect(countCharges(stand)).toBe(0);
  });

  it("is owed once when a second automatic repeat of the grace is declined too", async () => {
    const { stand, subscriptionId } = await createAtTheRepeat();

    declineCharges(stand);
    await runOf(stand);
    stand.clock.advance(MS_PER_HOUR);
    await cleanupRaw.subscription.update({
      where: { id: subscriptionId },
      data: { nextChargeAt: stand.clock.now() },
    });
    await runOf(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["LAST_DAY"]);
    expect(countCharges(stand)).toBe(2);
  });
});

const createOwnDecline = (stand: PurchaseStand, failureCode: string) =>
  createRenewalRecord(stand, {
    stage: "CLOSED",
    failureCode,
    ageMs: MS_PER_HOUR,
    purchase: { startedBy: "ATHLETE" },
  });

const hasRetryLeftAfter = async (failureCodes: string[]): Promise<unknown> => {
  const { stand } = await createAtTheRepeat();

  for (const failureCode of failureCodes) {
    await createOwnDecline(stand, failureCode);
  }

  declineCharges(stand);
  await runOf(stand);

  return (await listOwedEmails(stand.buyer.id)).map(({ facts }) => facts);
};

describe("the own attempts in the email of the last day", () => {
  it("leave none to offer after the fifth decline, and one after the fourth", async () => {
    const declines = Array.from({ length: MAX_OWN_ATTEMPTS }, () => DECLINED_BY_BANK);

    expect({
      five: await hasRetryLeftAfter(declines),
      four: await hasRetryLeftAfter([...declines.slice(1), NOT_THE_CARDS_FAULT]),
    }).toEqual({
      five: [expect.objectContaining({ hasRetryLeft: false })],
      four: [expect.objectContaining({ hasRetryLeft: true })],
    });
  });
});

type SilentCase = {
  name: string;
  arrange: (stand: PurchaseStand) => Promise<unknown>;
};

const SILENT_REPEATS: SilentCase[] = [
  ...OUTAGES.map(([name, toError]) => ({
    name,
    arrange: async (stand: PurchaseStand) => failCharges(stand, await toError()),
  })),
  {
    name: "a refusal of our token",
    arrange: async (stand) => failCharges(stand, await errorOfReply(401)),
  },
  {
    name: "a code that does not blame the card",
    arrange: async (stand) => declineCharges(stand, NOT_THE_CARDS_FAULT),
  },
  {
    name: "a repeat held for a charge in doubt",
    arrange: (stand) =>
      createRenewalRecord(stand, {
        stage: "UNCONFIRMED",
        failureCode: "NO_ANSWER",
        ageMs: MS_PER_HOUR,
      }),
  },
];

const runAfterTheGrace = async (stand: PurchaseStand): Promise<void> => {
  stand.clock.advance(TIME_LEFT_AT_THE_REPEAT_MS);
  await runOf(stand);
  stand.clock.advance(MS_PER_HOUR);
  await runOf(stand);
};

describe("a grace that ends without a declined repeat", () => {
  it.each(SILENT_REPEATS)("brings no last day, only the end: $name", async ({ arrange }) => {
    const { stand } = await createAtTheRepeat();

    await arrange(stand);
    await runOf(stand);
    await runAfterTheGrace(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CLOSED"]);
  });

  it("brings no last day, only the end: no run came in its second day", async () => {
    const { stand } = await createAtTheRepeat();

    declineCharges(stand);
    await runAfterTheGrace(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["CLOSED"]);
    expect(countCharges(stand)).toBe(0);
  });
});

const learnOfTheDecline = async (ageMs: number) => {
  const { stand, ...charge } = await createUnansweredCharge(ids, { ageMs, form: "in-grace" });

  failInvoice(charge.invoice, stand.clock.now(), DECLINED_BY_BANK);
  await settleByMessage(stand, charge);

  const learned = await listOwedKinds(stand.buyer.id);

  await runAfterTheGrace(stand);

  expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });

  return { learned, inTheEnd: await listOwedKinds(stand.buyer.id) };
};

describe("a declined repeat that is learned of late", () => {
  it("brings the last day only before the end of the grace", async () => {
    expect({
      before: await learnOfTheDecline(REPEAT_MS - 1),
      atTheEnd: await learnOfTheDecline(REPEAT_MS),
    }).toEqual({
      before: { learned: ["LAST_DAY"], inTheEnd: ["LAST_DAY", "CLOSED"] },
      atTheEnd: { learned: [], inTheEnd: ["CLOSED"] },
    });
  });
});

const learnOfADeclineOf = async (startedBy: "RUN" | "ATHLETE") => {
  const { stand } = await createAtTheRepeat();
  const charge = await createInvoicedRenewal(stand, { purchase: { startedBy } });

  stand.clock.advance(MS_PER_HOUR);
  failInvoice(charge.invoice, stand.clock.now(), DECLINED_BY_BANK);
  await settleByMessage(stand, charge);

  return listOwedKinds(stand.buyer.id);
};

describe("a decline in the grace that a message tells of", () => {
  it("brings the last day for a charge of the run and nothing for an own attempt", async () => {
    expect({
      run: await learnOfADeclineOf("RUN"),
      athlete: await learnOfADeclineOf("ATHLETE"),
    }).toEqual({ run: ["LAST_DAY"], athlete: [] });
  });
});
