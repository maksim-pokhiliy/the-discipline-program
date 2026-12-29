import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { listOwedEmails } from "../../test/owed-email-reads";
import { after, createSubscriber } from "../../test/renewal-fixtures";
import { archiveProgram, runAt } from "../../test/upcoming-end-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const CHANGES = [
  {
    change: "the spring change, 71 hours",
    toldAt: new Date("2027-03-26T13:00:00.000Z"),
    endsAt: new Date("2027-03-29T12:00:00.000Z"),
  },
  {
    change: "the autumn change, 73 hours",
    toldAt: new Date("2027-10-29T11:00:00.000Z"),
    endsAt: new Date("2027-11-01T12:00:00.000Z"),
  },
];

describe("the last three days of a period over a change of the clock", () => {
  it.each(CHANGES)(
    "bring the notice of a closed program from three Kyiv days before the end: $change",
    async ({ toldAt, endsAt }) => {
      const subscriber = await createSubscriber(ids, { form: "running", endsAt });
      const { stand } = subscriber;

      await archiveProgram(subscriber);

      const sooner = await runAt(stand, after(toldAt, -1));
      const inTime = await runAt(stand, toldAt);

      expect([sooner.notices, inTime.notices]).toEqual([0, 1]);
      expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
        { kind: "PROGRAM_CLOSED", createdAt: toldAt },
      ]);
    },
  );

  it.each(CHANGES)(
    "bring the reminder of the end from three Kyiv days before it: $change",
    async ({ toldAt, endsAt }) => {
      const { stand } = await createSubscriber(ids, {
        form: "running",
        endsAt,
        subscription: { autoRenew: false, cardToken: null },
      });

      const sooner = await runAt(stand, after(toldAt, -1));
      const inTime = await runAt(stand, toldAt);

      expect([sooner.reminders, inTime.reminders]).toEqual([0, 1]);
      expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
        { kind: "ENDS_SOON", createdAt: toldAt },
      ]);
    },
  );
});
