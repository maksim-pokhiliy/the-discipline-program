import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { type Clock, createClock } from "../../test/concurrency";
import {
  createFakeEmail,
  type EmailAnswer,
  failedWith,
  type FakeEmail,
  NOT_CONFIGURED,
  SENT,
} from "../../test/fake-email";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";
import { type RefusedWrites, refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";

import { createBillingEmailApi } from "./email-sending";

const HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);

const ids = createBillingFixtureIds();
const refusals: RefusedWrites[] = [];

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(refusals.splice(0).map((refusal) => refusal.allow()));
  await cleanupBillingFixtures(ids);
});

const sendSoon = ({ sendEmail }: FakeEmail, { now }: Clock): Promise<void> =>
  createBillingEmailApi({ sendEmail, now }).sendSoon();

const expectNoError = (): void => {
  expect(errorEventsOf(observers)).toEqual([]);
  expect(observers.reports).toEqual([]);
};

describe("the sending after an answer", () => {
  it("takes an email that was never tried and leaves a tried one to the run", async () => {
    const tried = await createOwedEmail(ids, "ACTIVE", {
      email: { firstTriedAt: HOUR_AGO, triedAt: HOUR_AGO, attempts: 1, createdAt: HOUR_AGO },
    });
    const fresh = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    await sendSoon(mail, clock);
    expect(keysSentBy(mail)).toEqual([fresh.email.eventKey]);
    expect(await readEmail(fresh)).toMatchObject({ outcome: "SENT" });
    expect(await readEmail(tried)).toEqual(tried.email);

    await sendList(mail, clock);
    expect(keysSentBy(mail)).toEqual(keysOf([fresh, tried]));
  });

  it("sends ten emails at most", async () => {
    const crowd = await createOwedCrowd(ids, 11);
    const mail = createFakeEmail();

    await sendSoon(mail, createClock(PURCHASE_NOW));

    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 10)));
  });

  it("starts nothing after thirty seconds", async () => {
    const crowd = await createOwedCrowd(ids, 4);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(() => {
      clock.advance(14 * MS_PER_SECOND);

      return SENT;
    });
    await sendSoon(mail, clock);

    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 3)));
  });
});

const throwing: EmailAnswer = async () => {
  throw new Error("synthetic failure of the sender");
};

describe("a sender that fails after an answer", () => {
  it.each<[string, EmailAnswer]>([
    ["is not configured", NOT_CONFIGURED],
    ["is refused with a 401", failedWith(401, "missing_api_key")],
    ["is refused with a 429", failedWith(429, "rate_limit_exceeded")],
    ["does not answer", failedWith(null, "timeout")],
    ["refuses the email", failedWith(422, "validation_error")],
    ["throws", throwing],
  ])("%s: nothing is rejected or reported, and the run sends later", async (_name, answer) => {
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(answer);
    await expect(sendSoon(mail, clock)).resolves.toBeUndefined();
    expect(mail.sent.length).toBeGreaterThan(0);
    expectNoError();

    mail.sent.length = 0;
    mail.answerAlways(SENT);
    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);

    expect(keysSentBy(mail).sort()).toEqual(keysOf(crowd).sort());
  });
});

describe("an email whose facts cannot be read after an answer", () => {
  it("stays owed without an error, and a later run gives it up with one", async () => {
    const broken = await createOwedEmail(ids, "ACTIVE", { facts: { amountCents: "a lot" } });
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    await expect(sendSoon(mail, clock)).resolves.toBeUndefined();
    expect(mail.sent).toEqual([]);
    expect(await readEmail(broken)).toMatchObject({ outcome: null, settledAt: null });
    expectNoError();

    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);
    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);

    expect(mail.sent).toEqual([]);
    expect(await readEmail(broken)).toMatchObject({ outcome: "GIVEN_UP" });
    expect(errorEventsOf(observers)).toEqual(["billing.email.given_up"]);
    expect(observers.reports).toHaveLength(1);
  });
});

describe("a database that fails after an answer", () => {
  it("rejects nothing and reports nothing", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "id",
      value: owed.email.id,
    });

    refusals.push(refusal);

    await expect(sendSoon(mail, createClock(PURCHASE_NOW))).resolves.toBeUndefined();
    expect(await refusal.countRefused()).toBeGreaterThan(0);
    expect(mail.sent).toEqual([]);
    expectNoError();
  });
});
