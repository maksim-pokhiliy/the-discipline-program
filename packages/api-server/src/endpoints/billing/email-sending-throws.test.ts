import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, type EmailAnswer, failedWith } from "../../test/fake-email";
import {
  createOwedCrowd,
  keysOf,
  keysSentBy,
  type OwedEmail,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { PURCHASE_NOW } from "../../test/purchase-stand";

const THROWN_WORDS = "synthetic words of the sender";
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

const secretsOf = (crowd: OwedEmail[]): string[] => [
  THROWN_WORDS,
  ...crowd.flatMap(({ buyer }) => [buyer.email, buyer.name ?? ""]),
];

const throwingAbout =
  (crowd: OwedEmail[]): EmailAnswer =>
  async () => {
    throw new Error(secretsOf(crowd).join(" "));
  };

const expectNothingTold = async (crowd: OwedEmail[]): Promise<void> => {
  const rows = await Promise.all(crowd.map(readEmail));
  const told = textOf([observers.lines, observers.reports, rows]);
  const secrets = secretsOf(crowd);

  expect(secrets).not.toContain("");
  expect(secrets.filter((secret) => told.includes(secret))).toEqual([]);
};

const OWED_AFTER_A_TRY = { attempts: 1, outcome: null, settledAt: null };

describe("a sender that throws", () => {
  it("leaves the email owed and lets the next one out, and its words are told nowhere", async () => {
    const crowd = await createOwedCrowd(ids, 2);
    const mail = createFakeEmail();

    mail.answerNext(throwingAbout(crowd));

    expect(await sendList(mail, createClock(PURCHASE_NOW))).toEqual({
      done: 1,
      failed: 1,
      stoppedBy: null,
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd));
    expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
      OWED_AFTER_A_TRY,
      { attempts: 1, outcome: "SENT" },
    ]);
    expect(errorEventsOf(observers)).toEqual([]);
    await expectNothingTold(crowd);
  });

  it.each<[string, (thrown: EmailAnswer) => EmailAnswer[]]>([
    ["three throws", (thrown) => [thrown, thrown, thrown]],
    ["a silence between two throws", (thrown) => [thrown, SILENT, thrown]],
  ])("ends the list at the third in a row with one error: %s", async (_name, toAnswers) => {
    const crowd = await createOwedCrowd(ids, 4);
    const mail = createFakeEmail();

    mail.answerNext(...toAnswers(throwingAbout(crowd)));

    expect(await sendList(mail, createClock(PURCHASE_NOW))).toEqual({
      done: 0,
      failed: 3,
      stoppedBy: "OUTAGE",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 3)));
    expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
      OWED_AFTER_A_TRY,
      OWED_AFTER_A_TRY,
      OWED_AFTER_A_TRY,
      { attempts: 0, triedAt: null },
    ]);
    expect(errorEventsOf(observers)).toEqual(["billing.email.sender_unavailable"]);
    expect(observers.reports).toHaveLength(1);
    await expectNothingTold(crowd);
  });
});
