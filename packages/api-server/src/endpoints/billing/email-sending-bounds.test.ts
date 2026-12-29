import { type BillingEmailKind, type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailDelivery } from "../../infrastructure/email/email-delivery";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import {
  createOwedEmail,
  keysSentBy,
  type OwedEmail,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const KEY_IS_SAFE_MS = 23 * MS_PER_HOUR;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const triedFor = (ms: number): Partial<Prisma.BillingEmailUncheckedCreateInput> => ({
  firstTriedAt: after(PURCHASE_NOW, -ms),
  triedAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  attempts: 1,
});

const TRIED = triedFor(2 * MS_PER_HOUR);

const expectGivenUpOnce = (emailId: string): void => {
  const lines = observers.linesOf("billing.email.given_up");

  expect(errorEventsOf(observers)).toEqual(["billing.email.given_up"]);
  expect(observers.reports).toHaveLength(1);
  expect(textOf(lines)).toContain(emailId);
};

describe("an email that was tried without an end", () => {
  it("is given up once the first try is more than 23 hours old, and a person hears of it once", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE", { email: triedFor(KEY_IS_SAFE_MS + 1) });
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    await sendList(mail, clock);
    expect(await readEmail(owed)).toMatchObject({ outcome: "GIVEN_UP", settledAt: PURCHASE_NOW });

    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);
    expect(mail.sent).toEqual([]);
    expectGivenUpOnce(owed.email.id);
  });

  it("is sent again up to then", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE", { email: triedFor(KEY_IS_SAFE_MS - 1) });
    const mail = createFakeEmail();

    await sendList(mail, createClock(PURCHASE_NOW));

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
    expect(await readEmail(owed)).toMatchObject({ outcome: "SENT" });
  });
});

const REFUSED = failedWith(422, "validation_error");
const SILENT = failedWith(null, "timeout");

const createTried = async (replies: EmailDelivery[]) => {
  const owed = await createOwedEmail(ids, "ACTIVE");
  const mail = createFakeEmail();
  const clock = createClock(PURCHASE_NOW);

  const answerInNextRun = async (reply: EmailDelivery): Promise<void> => {
    mail.answerNext(reply);
    await sendList(mail, clock);
    clock.advance(MS_PER_HOUR);
  };

  for (const reply of replies) {
    await answerInNextRun(reply);
  }

  return { owed, mail, answerInNextRun };
};

const expectStillOwed = async (owed: OwedEmail, attempts: number): Promise<void> => {
  expect(await readEmail(owed)).toMatchObject({ attempts, outcome: null, settledAt: null });
  expect(errorEventsOf(observers)).toEqual([]);
};

describe("an email that is refused after other answers", () => {
  it.each<[string, EmailDelivery[]]>([
    ["two attempts without an answer", [SILENT, SILENT]],
    ["a refusal and an attempt without an answer", [REFUSED, SILENT]],
  ])("is given up at the third attempt with one error: %s", async (_name, earlier) => {
    const { owed, mail, answerInNextRun } = await createTried(earlier);

    await expectStillOwed(owed, 2);
    await answerInNextRun(REFUSED);

    expect(await readEmail(owed)).toMatchObject({
      attempts: 3,
      outcome: "GIVEN_UP",
      failureCode: "HTTP_422:validation_error",
    });

    await answerInNextRun(REFUSED);
    expect(mail.sent).toHaveLength(3);
    expectGivenUpOnce(owed.email.id);
  });

  it("is given up at the third attempt by a 400 that is not about the key", async () => {
    const { owed, answerInNextRun } = await createTried([SILENT, SILENT]);

    await expectStillOwed(owed, 2);
    await answerInNextRun(failedWith(400, "validation_error"));

    expect(await readEmail(owed)).toMatchObject({
      attempts: 3,
      outcome: "GIVEN_UP",
      failureCode: "HTTP_400:validation_error",
    });
    expectGivenUpOnce(owed.email.id);
  });

  it("is still owed after three attempts without an answer, and given up by a refusal then", async () => {
    const { owed, answerInNextRun } = await createTried([SILENT, SILENT, SILENT]);

    await expectStillOwed(owed, 3);
    await answerInNextRun(REFUSED);

    expect(await readEmail(owed)).toMatchObject({ attempts: 4, outcome: "GIVEN_UP" });
    expectGivenUpOnce(owed.email.id);
  });
});

describe("an email at its last moment", () => {
  const LAPSES_AT = after(PURCHASE_NOW, MS_PER_DAY);

  it.each([
    ["never tried: it lapses in silence", {}, "LAPSED"],
    ["tried: a person hears of it once", TRIED, "GIVEN_UP"],
  ])("is not sent, %s", async (_name, tries, outcome) => {
    const owed = await createOwedEmail(ids, "ACTIVE", {
      email: { lapsesAt: PURCHASE_NOW, ...tries },
    });
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    await sendList(mail, clock);
    expect(await readEmail(owed)).toMatchObject({ outcome, settledAt: PURCHASE_NOW });

    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);
    expect(mail.sent).toEqual([]);

    if (outcome === "GIVEN_UP") {
      expectGivenUpOnce(owed.email.id);
    } else {
      expect(errorEventsOf(observers)).toEqual([]);
      expect(observers.reports).toEqual([]);
    }
  });

  it("is still sent just before it", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE", { email: { lapsesAt: LAPSES_AT } });
    const mail = createFakeEmail();

    await sendList(mail, createClock(after(LAPSES_AT, -1)));

    expect(keysSentBy(mail)).toEqual([owed.email.eventKey]);
  });
});

describe("an email whose facts cannot be read", () => {
  it.each<[BillingEmailKind, Record<string, unknown>]>([
    ["ACTIVE", { amountCents: "a lot" }],
    ["CHARGE_FAILED", { repeatAt: "tomorrow" }],
  ])("is given up with one error, and the others go out: %s", async (kind, facts) => {
    const broken = await createOwedEmail(ids, kind, {
      facts,
      email: { createdAt: after(PURCHASE_NOW, -MS_PER_HOUR) },
    });
    const sound = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    await sendList(mail, clock);
    clock.advance(MS_PER_HOUR);
    await sendList(mail, clock);

    expect(await readEmail(broken)).toMatchObject({ outcome: "GIVEN_UP" });
    expect(keysSentBy(mail)).toEqual([sound.email.eventKey]);
    expectGivenUpOnce(broken.email.id);
  });
});
