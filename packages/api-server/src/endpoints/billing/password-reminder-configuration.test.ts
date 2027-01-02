import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupOrderFixtures, listLinksOf } from "../../test/order-fixtures";
import { keysSentBy } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createNewcomer,
  ENDS_AT,
  REMINDED_AT,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const KEY = process.env.BILLING_ENCRYPTION_KEY;

const ids = createBillingFixtureIds();

beforeEach(() => {
  vi.stubEnv("SKIP_ENV_VALIDATION", undefined);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
  await cleanupOrderFixtures(ids);
});

const runWithKey = async (
  key: string | undefined,
  { clock, payment, buyer }: PurchaseStand,
  instant: Date,
) => {
  vi.resetModules();
  vi.stubEnv("BILLING_ENCRYPTION_KEY", key);
  clock.set(instant);

  const { observeBilling } = await import("../../test/billing-observers");
  const { createBillingRunApi } = await import("./billing-run");
  const observers = observeBilling();
  const mail = createFakeEmail();
  const { reminders } = await createBillingRunApi({
    getPayment: () => payment.port,
    sendEmail: mail.sendEmail,
    now: clock.now,
  }).run();

  return {
    reminders,
    kinds: await listOwedKinds(buyer.id),
    links: (await listLinksOf(buyer.id)).length,
    sent: keysSentBy(mail),
    failures: observers.linesOf("billing.subscription.notice_failed").length,
  };
};

describe("the reminder on a server without the encryption key", () => {
  it("is not owed and not reported, and comes with the first run that has the key", async () => {
    const { stand, subscription } = await createNewcomer(ids);

    expect({
      without: await runWithKey(undefined, stand, REMINDED_AT),
      withKey: await runWithKey(KEY, stand, after(REMINDED_AT, MS_PER_HOUR)),
    }).toEqual({
      without: { reminders: 0, kinds: [], links: 0, sent: [], failures: 0 },
      withKey: {
        reminders: 1,
        kinds: ["PASSWORD_REMINDER"],
        links: 1,
        sent: [reminderKeyOf(subscription.id, ENDS_AT)],
        failures: 0,
      },
    });
  });
});
