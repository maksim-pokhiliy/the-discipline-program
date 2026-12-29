import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, failedWith, NOT_CONFIGURED } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  createOwedCrowd,
  createOwedEmail,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

import { createBillingEmailApi } from "./email-sending";

const SILENT = failedWith(null, "timeout");
const HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);
const TRIED = { firstTriedAt: HOUR_AGO, triedAt: HOUR_AGO, attempts: 1 };

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("an email of a deleted athlete", () => {
  it.each([
    ["was tried and its last moment has come", { ...TRIED, lapsesAt: PURCHASE_NOW }, {}],
    ["cannot be read", {}, { amountCents: "a lot" }],
  ])("lapses without an error also when it %s", async (_name, email, facts) => {
    const owed = await createOwedEmail(ids, "ACTIVE", { email, facts });

    await cleanupRaw.user.update({ where: { id: owed.buyer.id }, data: { deletedAt: HOUR_AGO } });
    await sendList(createFakeEmail(), createClock(PURCHASE_NOW));

    expect(await readEmail(owed)).toMatchObject({ outcome: "LAPSED" });
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("the third sending in a row without an answer", () => {
  it("is still the third when an email between them lapsed unsent", async () => {
    const crowd = await createOwedCrowd(ids, 5);
    const mail = createFakeEmail();

    await cleanupRaw.billingEmail.update({
      where: { id: crowd[1]?.email.id ?? "" },
      data: { lapsesAt: PURCHASE_NOW },
    });
    mail.answerAlways(SILENT);

    expect(await sendList(mail, createClock(PURCHASE_NOW))).toEqual({
      done: 1,
      failed: 3,
      stoppedBy: "OUTAGE",
    });
    expect(mail.sent).toHaveLength(3);
  });
});

describe("an email that is not configured after an answer", () => {
  it("is a warning with the id of the email and stays as if never tried", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const { sendEmail, answerAlways } = createFakeEmail();
    const { now } = createClock(PURCHASE_NOW);

    answerAlways(NOT_CONFIGURED);
    await createBillingEmailApi({ sendEmail, now }).sendSoon();

    expect(observers.linesOf("billing.email.not_sent")).toEqual([
      {
        level: "warn",
        message: "billing.email.not_sent",
        data: { emailId: owed.email.id, kind: "ACTIVE", failureCode: "NOT_CONFIGURED" },
      },
    ]);
    expect(await readEmail(owed)).toEqual(owed.email);
  });
});

describe("the error of a run without its email variables", () => {
  it.each(["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_REPLY_TO"])("names %s", async (name) => {
    const mail = createFakeEmail();

    await createOwedEmail(ids, "ACTIVE");
    mail.answerAlways(NOT_CONFIGURED);
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(observers.reports).toHaveLength(1);
    expect(textOf(observers.reports)).toContain(name);
  });
});
