import { SubscriptionStatus } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createClock } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  ATHLETE_KINDS,
  type AthleteKind,
  closedSubscription,
  contentlessDay,
  corruptDay,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  openSubscription,
  type ProgramAthlete,
  readProgram,
  restDay,
  servedTraining,
  type SubscriptionForm,
  textDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";
import {
  CORRUPT_ANSWER,
  NO_PROGRAM_ANSWER,
  okAnswer,
  requestProgram,
  restBody,
  textBody,
  trainingBody,
} from "../../test/mobile-shim-stand";
import { MS_PER_SECOND } from "../../test/purchase-stand";

import { createGetProgramApi } from "./get-program";

const ids = createBillingFixtureIds();

const START = new Date("2026-11-01T09:30:00.000Z");
const EARLIER_END = new Date("2026-11-29T09:30:00.000Z");
const END = new Date("2026-12-10T09:30:00.000Z");
const LONG_AFTER_END = new Date("2027-06-01T00:00:00.000Z");
const SECOND_BEFORE_END = new Date(END.getTime() - MS_PER_SECOND);
const SECOND_AFTER_END = new Date(END.getTime() + MS_PER_SECOND);

const PAID_DATE = "2026-11-10";
const DATE = "2026-12-10";
const DATE_AFTER_END = "2026-12-25";
const EXERCISE = "clean and jerk";

const DAYS = [PAID_DATE, DATE, DATE_AFTER_END].map((date) => trainingDay(date, EXERCISE));

const ONE_OFF: SubscriptionForm = {
  status: SubscriptionStatus.ACTIVE,
  autoRenew: false,
  currentPeriodStart: START,
  currentPeriodEnd: END,
};

const CANCELED: SubscriptionForm = {
  ...ONE_OFF,
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  canceledAt: EARLIER_END,
};

const PAST_DUE: SubscriptionForm = {
  ...ONE_OFF,
  status: SubscriptionStatus.PAST_DUE,
  autoRenew: true,
  currentPeriodEnd: EARLIER_END,
};

const createSubscribedAthlete = async (
  kind: AthleteKind,
  subscription: SubscriptionForm,
): Promise<{ athlete: ProgramAthlete; subscriptionId: string | null }> => {
  const athlete = await createProgramAthlete(ids, kind);
  const planId = await createLinkedPlan(ids, athlete, DAYS);
  const { subscriptionId } = await enroll(ids, planId, athlete, { subscription });

  return { athlete, subscriptionId };
};

const setSubscription = async (id: string | null, form: SubscriptionForm): Promise<void> => {
  await cleanupRaw.subscription.updateMany({ where: { id: id ?? "" }, data: form });
};

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the moment that closes the program", () => {
  it.each<[name: string, form: SubscriptionForm]>([
    ["the grace of a failed charge", { ...PAST_DUE, graceEndsAt: END }],
    ["a one-off period", ONE_OFF],
    ["a cancelled period", CANCELED],
  ])("is the end of %s", async (_name, form) => {
    const { athlete } = await createSubscribedAthlete("GENERAL", form);

    expect({
      atTheEnd: await readProgram(athlete, DATE, END),
      secondAfter: await readProgram(athlete, DATE, SECOND_AFTER_END),
      secondBefore: await readProgram(athlete, DATE, SECOND_BEFORE_END),
    }).toEqual({
      atTheEnd: textDay(athlete, DATE),
      secondAfter: textDay(athlete, DATE),
      secondBefore: servedTraining(athlete, DATE, EXERCISE),
    });
  });

  it.each<[name: string, form: SubscriptionForm]>([
    [
      "an expired subscription",
      { ...ONE_OFF, status: SubscriptionStatus.EXPIRED, endedAt: EARLIER_END },
    ],
    ["a failed charge without a grace", { ...PAST_DUE, graceEndsAt: null }],
  ])("has passed for %s", async (_name, form) => {
    const { athlete } = await createSubscribedAthlete("GENERAL", form);

    expect(await readProgram(athlete, DATE, SECOND_BEFORE_END)).toEqual(textDay(athlete, DATE));
  });

  it("comes between two reads through one api", async () => {
    const { athlete } = await createSubscribedAthlete("GENERAL", ONE_OFF);
    const clock = createClock(SECOND_BEFORE_END);
    const { getProgram } = createGetProgramApi({ now: clock.now });
    const read = () => getProgram(athlete.identity, athlete.identity.legacyUserId, DATE);
    const beforeTheEnd = await read();

    clock.set(SECOND_AFTER_END);

    expect({ beforeTheEnd, afterTheEnd: await read() }).toEqual({
      beforeTheEnd: servedTraining(athlete, DATE, EXERCISE),
      afterTheEnd: textDay(athlete, DATE),
    });
  });

  it("never comes for an active subscription that renews itself", async () => {
    const { athlete } = await createSubscribedAthlete("GENERAL", { ...ONE_OFF, autoRenew: true });

    expect(await readProgram(athlete, DATE, LONG_AFTER_END)).toEqual(
      servedTraining(athlete, DATE, EXERCISE),
    );
  });
});

describe("an open subscription", () => {
  it.each(ATHLETE_KINDS)(
    "leaves every answer to the published day for a %s athlete",
    async (kind) => {
      const athlete = await createProgramAthlete(ids, kind);
      const planId = await createLinkedPlan(ids, athlete, [
        trainingDay("2026-12-01", EXERCISE, { legacyRowId: 81 }),
        restDay("2026-12-02", { legacyRowId: 82 }),
        contentlessDay("2026-12-03"),
        corruptDay("2026-12-04"),
      ]);

      await enroll(ids, planId, athlete, { subscription: openSubscription(new Date()) });

      expect({
        training: await requestProgram(athlete, "2026-12-01"),
        rest: await requestProgram(athlete, "2026-12-02"),
        contentless: await requestProgram(athlete, "2026-12-03"),
        corrupt: await requestProgram(athlete, "2026-12-04"),
        empty: await requestProgram(athlete, "2026-12-05"),
      }).toEqual({
        training: okAnswer(trainingBody(athlete, 81, "2026-12-01", EXERCISE)),
        rest: okAnswer(restBody(athlete, 82, "2026-12-02")),
        contentless: NO_PROGRAM_ANSWER,
        corrupt: CORRUPT_ANSWER,
        empty: NO_PROGRAM_ANSWER,
      });
    },
  );
});

describe("the date asked for", () => {
  it("does not open a day of the paid period to a closed athlete", async () => {
    const { athlete } = await createSubscribedAthlete("GENERAL", ONE_OFF);

    expect(await readProgram(athlete, PAID_DATE, SECOND_AFTER_END)).toEqual(
      textDay(athlete, PAID_DATE),
    );
  });

  it("does not close a day after the period to an open athlete", async () => {
    const { athlete } = await createSubscribedAthlete("GENERAL", ONE_OFF);

    expect(await readProgram(athlete, DATE_AFTER_END, SECOND_BEFORE_END)).toEqual(
      servedTraining(athlete, DATE_AFTER_END, EXERCISE),
    );
  });
});

describe("a payment", () => {
  it.each(ATHLETE_KINDS)(
    "gives a closed %s athlete the same answer as before the closing",
    async (kind) => {
      const { athlete, subscriptionId } = await createSubscribedAthlete(
        kind,
        openSubscription(new Date()),
      );
      const beforeTheClosing = await requestProgram(athlete, DATE);

      await setSubscription(subscriptionId, closedSubscription(new Date()));

      const closed = await requestProgram(athlete, DATE);

      await setSubscription(subscriptionId, openSubscription(new Date()));

      const afterThePayment = await requestProgram(athlete, DATE);
      const open = okAnswer(trainingBody(athlete, 41, DATE, EXERCISE));

      expect({ beforeTheClosing, closed, afterThePayment }).toEqual({
        beforeTheClosing: open,
        closed: okAnswer(textBody(athlete, DATE)),
        afterThePayment: open,
      });
    },
  );
});
