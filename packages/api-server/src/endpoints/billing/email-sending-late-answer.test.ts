import { type BillingEmail } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailDelivery } from "../../infrastructure/email/email-delivery";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createClock, createGate } from "../../test/concurrency";
import { createFakeEmail, failedWith, SENT } from "../../test/fake-email";
import { createOwedEmail, readEmail, sendList } from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const TAKEN_OVER_AFTER_MS = 10 * MS_PER_MINUTE + 1;
const TRIED_TWICE = {
  firstTriedAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
  triedAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  attempts: 2,
};

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const LATE_ANSWERS: { late: string; lateAnswer: EmailDelivery }[] = [
  { late: "that it was sent", lateAnswer: SENT },
  { late: "a refusal at the third try", lateAnswer: failedWith(404, "not_found") },
  { late: "a refused key", lateAnswer: failedWith(401, "missing_api_key") },
  { late: "no answer at all", lateAnswer: failedWith(null, "timeout") },
];

const SETTLEMENTS: { settled: string; reply: EmailDelivery; left: Partial<BillingEmail> }[] = [
  { settled: "sent", reply: SENT, left: { outcome: "SENT" } },
  {
    settled: "given up",
    reply: failedWith(422, "validation_error"),
    left: { outcome: "GIVEN_UP", failureCode: "HTTP_422:validation_error" },
  },
];

const CASES = SETTLEMENTS.flatMap((settlement) =>
  LATE_ANSWERS.map((answer) => ({ ...settlement, ...answer })),
);

describe("an email that another sender has settled", () => {
  it.each(CASES)(
    "stays $settled when the first sender hears late: $late",
    async ({ reply, left, lateAnswer }) => {
      const owed = await createOwedEmail(ids, "ACTIVE", { email: TRIED_TWICE });
      const mail = createFakeEmail();
      const clock = createClock(PURCHASE_NOW);
      const gate = createGate();

      mail.answerNext(async () => {
        await gate.pass();

        return lateAnswer;
      }, reply);

      const first = sendList(mail, clock);

      await Promise.race([gate.reached, first]);

      try {
        clock.advance(TAKEN_OVER_AFTER_MS);
        await sendList(mail, clock);

        const settled = await readEmail(owed);

        expect(settled).toMatchObject({ ...left, settledAt: clock.now(), attempts: 4 });

        clock.advance(MS_PER_MINUTE);
        gate.open();
        await first;

        expect(await readEmail(owed)).toEqual(settled);
      } finally {
        gate.open();
        await Promise.allSettled([first]);
      }
    },
  );
});
