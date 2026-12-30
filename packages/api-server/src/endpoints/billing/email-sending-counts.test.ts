import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailDelivery } from "../../infrastructure/email/email-delivery";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createClock, holdTransaction } from "../../test/concurrency";
import { createFakeEmail, failedWith, NOT_CONFIGURED, SENT } from "../../test/fake-email";
import { untilAllWait } from "../../test/lock-waiters";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const REFUSED = failedWith(422, "validation_error");
const SILENT = failedWith(null, "timeout");
const HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Owed = NonNullable<Parameters<typeof createOwedEmail>[2]>;
type CountedCase = [name: string, owed: Owed, reply: EmailDelivery];

const triedSince = (firstTriedAt: Date, attempts: number): Owed => ({
  email: { firstTriedAt, triedAt: HOUR_AGO, attempts },
});

const DONE: CountedCase[] = [
  ["was sent", {}, SENT],
  ["went out under its key before", {}, failedWith(409, "invalid_idempotent_request")],
  ["lapsed at its last moment", { email: { lapsesAt: PURCHASE_NOW } }, SENT],
  [
    "lapsed because it is no longer true",
    { row: { status: "CANCELED", canceledAt: PURCHASE_NOW, cardToken: null } },
    SENT,
  ],
];

const FAILED: CountedCase[] = [
  ["was refused", {}, REFUSED],
  ["had no answer", {}, SILENT],
  ["is on its way already", {}, failedWith(409, "concurrent_idempotent_requests")],
  ["was given up at its third refusal", triedSince(HOUR_AGO, 2), REFUSED],
  ["was given up a day after its first try", triedSince(after(HOUR_AGO, -MS_PER_DAY), 1), SENT],
  ["was given up because its facts cannot be read", { facts: { amountCents: "a lot" } }, SENT],
];

const countOne = async (owed: Owed, reply: EmailDelivery) => {
  const mail = createFakeEmail();

  await createOwedEmail(ids, "ACTIVE", owed);
  mail.answerNext(reply);

  return sendList(mail, createClock(PURCHASE_NOW));
};

describe("the counts of a list of emails", () => {
  it.each(DONE)("hold as done one that %s", async (_name, owed, reply) => {
    expect(await countOne(owed, reply)).toEqual({ done: 1, failed: 0, stoppedBy: null });
  });

  it.each(FAILED)("hold as failed one that %s", async (_name, owed, reply) => {
    expect(await countOne(owed, reply)).toEqual({ done: 0, failed: 1, stoppedBy: null });
  });

  it("hold one that two senders listed in the list of one of them only", async () => {
    const { email } = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);
    const held = await holdTransaction(
      (tx) => tx.$executeRaw`SELECT 1 FROM app_billing_emails WHERE id = ${email.id} FOR UPDATE`,
    );
    const senders = [sendList(mail, clock), sendList(mail, clock)];

    try {
      await untilAllWait(senders, "app_billing_emails");
    } finally {
      await held.commit();
    }

    const lists = await Promise.all(senders);

    expect(lists.sort((one, other) => one.done - other.done)).toEqual([
      { done: 0, failed: 0, stoppedBy: null },
      { done: 1, failed: 0, stoppedBy: null },
    ]);
  });
});

describe("a list of emails that ends early", () => {
  it.each<[string, EmailDelivery]>([
    ["a missing configuration", NOT_CONFIGURED],
    ["a 400 for the key", failedWith(400, "invalid_api_key")],
    ["a 401", failedWith(401, "missing_api_key")],
    ["a 403", failedWith(403, "validation_error")],
    ["a 429", failedWith(429, "rate_limit_exceeded")],
  ])("is stopped as refused and holds that email as failed: %s", async (_name, reply) => {
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();

    mail.answerNext(SENT, reply);

    expect(await sendList(mail, createClock(PURCHASE_NOW))).toEqual({
      done: 1,
      failed: 1,
      stoppedBy: "REFUSED",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 2)));
  });

  it("is stopped as an outage by the third in a row without an answer", async () => {
    const crowd = await createOwedCrowd(ids, 5);
    const mail = createFakeEmail();

    mail.answerNext(SENT, SILENT, failedWith(500, "internal_server_error"), SILENT);

    expect(await sendList(mail, createClock(PURCHASE_NOW))).toEqual({
      done: 1,
      failed: 3,
      stoppedBy: "OUTAGE",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 4)));
  });
});
