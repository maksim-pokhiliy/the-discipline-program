import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  declineCharges,
  isOpenAt,
  payCharges,
  readRow,
} from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { LAPSE_MS, listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import {
  archiveProgram,
  bringProgramBack,
  IN_ELEVEN_DAYS,
  NOTICE_MS,
  runAt,
} from "../../test/upcoming-end-fixtures";

const PERIOD_ENDS_AT = IN_ELEVEN_DAYS;
const NOTICED_AT = after(PERIOD_ENDS_AT, -NOTICE_MS);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createRunning = async (): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, { form: "running", endsAt: PERIOD_ENDS_AT });

  payCharges(subscriber.stand);

  return subscriber;
};

const keyOf = ({ subscription: { id, currentPeriodEnd } }: Subscriber): string =>
  `program-closed:${id}:${currentPeriodEnd.toISOString()}`;

const ARCHIVED_BEFORE_THE_END = [
  {
    archived: "eleven days",
    silentRuns: [PURCHASE_NOW, after(NOTICED_AT, -MS_PER_HOUR), after(NOTICED_AT, -1)],
    archivedAt: PURCHASE_NOW,
    toldAt: NOTICED_AT,
    lapsesAt: PERIOD_ENDS_AT,
  },
  {
    archived: "three days",
    silentRuns: [],
    archivedAt: NOTICED_AT,
    toldAt: NOTICED_AT,
    lapsesAt: PERIOD_ENDS_AT,
  },
  {
    archived: "one hour",
    silentRuns: [],
    archivedAt: after(PERIOD_ENDS_AT, -MS_PER_HOUR),
    toldAt: after(PERIOD_ENDS_AT, -30 * MS_PER_MINUTE),
    lapsesAt: after(PERIOD_ENDS_AT, LAPSE_MS - 30 * MS_PER_MINUTE),
  },
];

describe("the notice of a program archived before the end of the period", () => {
  it.each(ARCHIVED_BEFORE_THE_END)(
    "is owed and sent once by the first run of the last three days: $archived before",
    async ({ silentRuns, archivedAt, toldAt, lapsesAt }) => {
      const subscriber = await createRunning();
      const { stand } = subscriber;
      const mail = createFakeEmail();
      const notices: number[] = [];

      stand.clock.set(archivedAt);
      await archiveProgram(subscriber);

      for (const instant of [...silentRuns, toldAt, after(toldAt, MS_PER_MINUTE)]) {
        notices.push((await runAt(stand, instant, mail)).notices);
      }

      expect(await listOwedEmails(stand.buyer.id)).toEqual([
        {
          eventKey: keyOf(subscriber),
          kind: "PROGRAM_CLOSED",
          facts: {
            productTitle: stand.onSale.product.title,
            accessEndsAt: PERIOD_ENDS_AT,
            isInGrace: false,
            isAccessOver: false,
          },
          createdAt: toldAt,
          lapsesAt,
        },
      ]);
      expect(notices).toEqual([...silentRuns.map(() => 0), 1, 0]);
      expect(mail.sent.map(({ email }) => email.subject)).toEqual([
        `No more renewals: ${stand.onSale.product.title}`,
      ]);
    },
  );

  it("takes the renewal and the card, and leaves the access until its end", async () => {
    const subscriber = await createRunning();
    const { stand } = subscriber;

    await archiveProgram(subscriber);
    await runAt(stand, NOTICED_AT);

    const told = await readRow(stand);

    expect(told).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      cardToken: null,
      nextChargeAt: null,
      canceledAt: null,
      currentPeriodEnd: PERIOD_ENDS_AT,
    });
    expect(isOpenAt(told, after(PERIOD_ENDS_AT, -1))).toBe(true);

    await runAt(stand, PERIOD_ENDS_AT);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: PERIOD_ENDS_AT });
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["PROGRAM_CLOSED"]);
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a program that is brought back", () => {
  it("before the notice renews, and the athlete hears of the renewal only", async () => {
    const subscriber = await createRunning();
    const { stand } = subscriber;

    await archiveProgram(subscriber);
    await runAt(stand, after(NOTICED_AT, -MS_PER_HOUR));
    await bringProgramBack(subscriber);
    await runAt(stand, NOTICED_AT);
    await runAt(stand, PERIOD_ENDS_AT);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["RENEWED"]);
  });

  it("after the notice does not renew, and brings no second email", async () => {
    const subscriber = await createRunning();
    const { stand } = subscriber;

    await archiveProgram(subscriber);
    await runAt(stand, NOTICED_AT);
    await bringProgramBack(subscriber);
    await runAt(stand, after(NOTICED_AT, MS_PER_DAY));
    await runAt(stand, PERIOD_ENDS_AT);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["PROGRAM_CLOSED"]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", autoRenew: false });
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a closed program that the charge itself finds", () => {
  it("at the end of the period is told of once, as an access that is over", async () => {
    const subscriber = await createRunning();
    const { stand } = subscriber;

    await archiveProgram(subscriber);
    await runAt(stand, PERIOD_ENDS_AT);
    await runAt(stand, after(PERIOD_ENDS_AT, MS_PER_HOUR));

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        eventKey: keyOf(subscriber),
        facts: { accessEndsAt: PERIOD_ENDS_AT, isInGrace: false, isAccessOver: true },
        createdAt: PERIOD_ENDS_AT,
        lapsesAt: after(PERIOD_ENDS_AT, LAPSE_MS),
      },
    ]);
    expect(countCharges(stand)).toBe(0);
  });

  it("in the grace is told of once, with the end of the grace and no closing email", async () => {
    const subscriber = await createSubscriber(ids, { form: "in-grace" });
    const { stand } = subscriber;
    const foundAt = stand.clock.now();
    const graceEndsAt = after(foundAt, MS_PER_DAY);

    declineCharges(stand);
    await archiveProgram(subscriber);
    await runAt(stand, foundAt);
    await runAt(stand, graceEndsAt);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        eventKey: keyOf(subscriber),
        kind: "PROGRAM_CLOSED",
        facts: { accessEndsAt: graceEndsAt, isInGrace: true, isAccessOver: false },
        createdAt: foundAt,
        lapsesAt: after(foundAt, LAPSE_MS),
      },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: graceEndsAt });
    expect(countCharges(stand)).toBe(0);
  });

  it.each([
    ["the spring change", "2027-03-26T12:00:00.000Z", "28 March 2027, 15:00 Kyiv time"],
    ["the autumn change", "2027-10-29T12:00:00.000Z", "31 October 2027, 14:00 Kyiv time"],
  ])("in a grace over %s is sent with the hour of the wall clock", async (_name, end, hour) => {
    const endsAt = new Date(end);
    const subscriber = await createSubscriber(ids, { form: "in-grace", endsAt });
    const mail = createFakeEmail();

    await archiveProgram(subscriber);
    await runAt(subscriber.stand, after(endsAt, MS_PER_DAY), mail);

    expect(mail.sent.map(({ email }) => email.text)).toEqual([
      expect.stringContaining(`Your access lasts until ${hour}.`),
    ]);
  });
});
