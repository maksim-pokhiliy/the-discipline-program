import { type BillingEmail } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailDelivery } from "../../infrastructure/email/email-delivery";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, failedWith, NOT_CONFIGURED, SENT } from "../../test/fake-email";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  type OwedEmail,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const REFUSED = failedWith(422, "validation_error");
const SILENT = failedWith(null, "timeout");

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createPair = async (): Promise<[OwedEmail, OwedEmail]> => {
  const [first, second] = await createOwedCrowd(ids, 2);

  if (first === undefined || second === undefined) {
    throw new Error("the crowd has no two emails");
  }

  return [first, second];
};

const triesOf = ({ triedAt, firstTriedAt, attempts, settledAt, outcome }: BillingEmail) => ({
  triedAt,
  firstTriedAt,
  attempts,
  settledAt,
  outcome,
});

describe("a reply after which the list goes on", () => {
  it.each<[string, EmailDelivery, Partial<BillingEmail>]>([
    [
      "another email went out under the key",
      failedWith(409, "invalid_idempotent_request"),
      {
        outcome: "SENT",
        settledAt: PURCHASE_NOW,
      },
    ],
    [
      "the same email is on its way",
      failedWith(409, "concurrent_idempotent_requests"),
      {
        outcome: null,
        settledAt: null,
      },
    ],
    ["a 400", failedWith(400, "invalid_idempotency_key"), { outcome: null, settledAt: null }],
    [
      "a 400 that is not about the key",
      failedWith(400, "validation_error"),
      { outcome: null, settledAt: null },
    ],
    ["a 404", failedWith(404, "not_found"), { outcome: null, settledAt: null }],
    ["a 422", REFUSED, { outcome: null, settledAt: null }],
    ["a 500", failedWith(500, "internal_server_error"), { outcome: null, settledAt: null }],
    ["no connection", failedWith(null, "application_error"), { outcome: null, settledAt: null }],
    ["no answer", SILENT, { outcome: null, settledAt: null }],
  ])("%s", async (_name, reply, left) => {
    const [first, second] = await createPair();
    const mail = createFakeEmail();

    mail.answerNext(reply);
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(await readEmail(first)).toMatchObject({ ...left, attempts: 1 });
    expect(await readEmail(second)).toMatchObject({ outcome: "SENT", attempts: 1 });
    expect(keysSentBy(mail)).toEqual(keysOf([first, second]));
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it("leaves the email owed, and the next run sends it under the same key", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerNext(SILENT);
    await sendList(mail, clock);
    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey, owed.email.eventKey]);
    expect(await readEmail(owed)).toMatchObject({ outcome: "SENT", attempts: 2 });
  });
});

describe("a reply that ends the list", () => {
  it.each<[string, EmailDelivery, string]>([
    ["not configured", NOT_CONFIGURED, "billing.email.not_configured"],
    ["a 400 for the key", failedWith(400, "invalid_api_key"), "billing.email.sender_refused"],
    ["a 401", failedWith(401, "missing_api_key"), "billing.email.sender_refused"],
    ["a 403", failedWith(403, "validation_error"), "billing.email.sender_refused"],
    ["a 429", failedWith(429, "rate_limit_exceeded"), "billing.email.sender_refused"],
  ])("counts no try and is one error: %s", async (_name, reply, error) => {
    const tried = {
      firstTriedAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
      triedAt: after(PURCHASE_NOW, -MS_PER_HOUR),
      attempts: 2,
    };
    const fresh = await createOwedEmail(ids, "ACTIVE");
    const old = await createOwedEmail(ids, "ACTIVE", { email: tried });
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(reply);
    await sendList(mail, clock);

    expect(keysSentBy(mail)).toEqual([fresh.email.eventKey]);
    expect(triesOf(await readEmail(fresh))).toEqual(triesOf(fresh.email));
    expect(errorEventsOf(observers)).toEqual([error]);
    expect(observers.reports).toHaveLength(1);

    mail.answerNext(SENT, reply);
    await sendList(mail, clock);

    expect(keysSentBy(mail).slice(1)).toEqual(keysOf([fresh, old]));
    expect(triesOf(await readEmail(old))).toEqual(triesOf(old.email));
  });

  it("is the third in a row without an answer, and that is one error", async () => {
    const crowd = await createOwedCrowd(ids, 4);
    const mail = createFakeEmail();

    mail.answerNext(
      failedWith(500, "internal_server_error"),
      SILENT,
      failedWith(503, "application_error"),
    );
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 3)));
    expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
      { attempts: 1, settledAt: null },
      { attempts: 1, settledAt: null },
      { attempts: 1, settledAt: null },
      { attempts: 0, triedAt: null },
    ]);
    expect(errorEventsOf(observers)).toEqual(["billing.email.sender_unavailable"]);
    expect(observers.reports).toHaveLength(1);
  });

  it("is not the third without an answer when one between them went out", async () => {
    const crowd = await createOwedCrowd(ids, 5);
    const mail = createFakeEmail();

    mail.answerNext(SILENT, SILENT, SENT, SILENT);
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(keysSentBy(mail)).toEqual(keysOf(crowd));
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("an address that always fails", () => {
  it("lets the others out and stands behind them in the next list", async () => {
    const failing = await createOwedEmail(ids, "ACTIVE", {
      email: { createdAt: after(PURCHASE_NOW, -MS_PER_HOUR) },
    });
    const others = await createOwedCrowd(ids, 2);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(({ to }) => (to.email === failing.buyer.email ? REFUSED : SENT));
    await sendList(mail, clock);
    expect(keysSentBy(mail)).toEqual(keysOf([failing, ...others]));

    const later = await createOwedEmail(ids, "ACTIVE");

    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);
    expect(keysSentBy(mail).slice(3)).toEqual(keysOf([later, failing]));
  });

  it("is given up at the third refusal with one error that names the email and the reason", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(REFUSED);

    for (const attempts of [1, 2]) {
      await sendList(mail, clock);
      expect(await readEmail(owed)).toMatchObject({
        attempts,
        settledAt: null,
        failureCode: "HTTP_422:validation_error",
      });
      expect(errorEventsOf(observers)).toEqual([]);
      clock.advance(MS_PER_HOUR);
    }

    await sendList(mail, clock);
    expect(await readEmail(owed)).toMatchObject({
      attempts: 3,
      outcome: "GIVEN_UP",
      settledAt: clock.now(),
      failureCode: "HTTP_422:validation_error",
    });

    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);

    const [error, ...more] = observers.linesOf("billing.email.given_up");
    const told = textOf(error);

    expect(mail.sent).toHaveLength(3);
    expect(more).toEqual([]);
    expect(error?.level).toBe("error");
    expect(
      [owed.email.id, "ACTIVE", "HTTP_422:validation_error"].filter((word) => !told.includes(word)),
    ).toEqual([]);
    expect(errorEventsOf(observers)).toEqual(["billing.email.given_up"]);
    expect(observers.reports).toHaveLength(1);
    expect(observers.linesOf("billing.email.not_sent").slice(0, 2)).toMatchObject([
      { level: "warn" },
      { level: "warn" },
    ]);
  });
});
