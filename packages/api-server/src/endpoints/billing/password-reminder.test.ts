import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createDueCrowd, createNeighbour, readRow } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  deleteAccount,
  LINK_LIFE_MS,
  listLinksOf,
  listLiveLinksOf,
} from "../../test/order-fixtures";
import { keysSentBy, listEmailsOf } from "../../test/owed-email-fixtures";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import {
  addSubscription,
  createNewcomer,
  createOtherNewcomer,
  ENDS_AT,
  REMINDED_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { runAt } from "../../test/upcoming-end-fixtures";

import { remindOfEnds } from "./upcoming-ends";

const ONE_OFF = { autoRenew: false, cardToken: null };
const CROWD = 300;
const CROWD_TIMEOUT_MS = 60_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("the reminder to a buyer without a password", () => {
  it("is owed and sent once, by the first run of the last three days", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const { buyer, onSale } = stand;
    const mail = createFakeEmail();
    const eventKey = reminderKeyOf(subscription.id, ENDS_AT);
    const reminders: number[] = [];

    for (const instant of [
      after(ENDS_AT, -4 * MS_PER_DAY),
      after(REMINDED_AT, -1),
      REMINDED_AT,
      after(REMINDED_AT, MS_PER_HOUR),
      after(ENDS_AT, -MS_PER_HOUR),
    ]) {
      reminders.push((await runAt(stand, instant, mail)).reminders);
    }

    expect(reminders).toEqual([0, 0, 1, 0, 0]);
    expect(
      (await listEmailsOf(buyer.id)).map(({ kind, eventKey: key, facts, createdAt, lapsesAt }) => ({
        kind,
        key,
        facts,
        createdAt,
        lapsesAt,
      })),
    ).toEqual([
      {
        kind: REMINDER,
        key: eventKey,
        facts: { productTitle: onSale.product.title, accessEndsAt: ENDS_AT.toISOString() },
        createdAt: REMINDED_AT,
        lapsesAt: ENDS_AT,
      },
    ]);
    expect(mail.sent.map(({ to, idempotencyKey }) => ({ to, idempotencyKey }))).toEqual([
      { to: { email: buyer.email }, idempotencyKey: eventKey },
    ]);
  });

  it("is counted in the report as it was and leaves the subscription alone", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const report = await runAt(stand, REMINDED_AT);

    expect(report.reminders).toBe(1);
    expect(Object.keys(report).sort()).toEqual([
      "charges",
      "emails",
      "ended",
      "isPaymentsAvailable",
      "notices",
      "orders",
      "questions",
      "refundChecks",
      "reminders",
      "stopped",
    ]);
    expect(await readRow(stand)).toEqual(subscription);
  });

  it.each([48, 1])("comes with the first run there is %i hours before the end", async (hours) => {
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();
    const instant = after(ENDS_AT, -hours * MS_PER_HOUR);

    await runAt(stand, instant, mail);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: REMINDER, createdAt: instant, lapsesAt: ENDS_AT },
    ]);
    expect(await listLiveLinksOf(stand.buyer.id)).toMatchObject([
      { createdAt: instant, expiresAt: after(instant, LINK_LIFE_MS) },
    ]);
    expect(mail.sent).toHaveLength(1);
  });

  it("still comes a millisecond before the end, and not at the end", async () => {
    const ended = await createNewcomer(ids);
    const ending = await createOtherNewcomer(ids, ended.stand, after(ENDS_AT, 1));
    const mail = createFakeEmail();

    await runAt(ended.stand, ENDS_AT, mail);

    expect({
      aMillisecondBefore: await listOwedKinds(ending.buyer.id),
      atTheEnd: await listOwedKinds(ended.stand.buyer.id),
    }).toEqual({ aMillisecondBefore: [REMINDER], atTheEnd: ["NO_PASSWORD"] });
    expect(mail.sent.map(({ to }) => to.email).sort()).toEqual(
      [ending.buyer.email, ended.stand.buyer.email].sort(),
    );
  });

  it("is told beside a period that ends for good, of another person and of his own", async () => {
    const { stand } = await createNewcomer(ids);
    const oneOff = { form: "running", endsAt: ENDS_AT, subscription: ONE_OFF } as const;
    const other = await createNeighbour(ids, stand, oneOff);
    const both = await createOtherNewcomer(ids, stand);
    const ofBoth = await addSubscription(ids, both, ENDS_AT);

    await cleanupRaw.subscription.update({
      where: { id: ofBoth.subscription.id },
      data: ONE_OFF,
    });

    expect((await runAt(stand, REMINDED_AT)).reminders).toBe(4);
    expect(await listOwedKinds(stand.buyer.id)).toEqual([REMINDER]);
    expect(await listOwedKinds(other.buyer.id)).toEqual(["ENDS_SOON"]);
    expect((await listOwedKinds(both.buyer.id)).sort()).toEqual(["ENDS_SOON", REMINDER]);
  });

  it("does not silence the notice of the same end once the renewal is off", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const mail = createFakeEmail();

    await runAt(stand, REMINDED_AT, mail);
    await cleanupRaw.subscription.update({ where: { id: subscription.id }, data: ONE_OFF });
    await runAt(stand, after(REMINDED_AT, MS_PER_HOUR), mail);

    expect(keysSentBy(mail)).toEqual([
      reminderKeyOf(subscription.id, ENDS_AT),
      `ends-soon:${subscription.id}:${ENDS_AT.toISOString()}`,
    ]);
  });
});

const lookAt = async (subscriber: Subscriber) => {
  const { stand } = subscriber;

  await runAt(stand, REMINDED_AT);

  return {
    kinds: await listOwedKinds(stand.buyer.id),
    links: (await listLinksOf(stand.buyer.id)).length,
  };
};

const createDeleted = async (): Promise<Subscriber> => {
  const subscriber = await createNewcomer(ids);

  await deleteAccount(subscriber.stand.buyer, PURCHASE_NOW);

  return subscriber;
};

describe("who gets the reminder", () => {
  it("is the buyer without a password whose period renews, and nobody else", async () => {
    const silent = { kinds: [], links: 0 };

    expect({
      withoutPassword: await lookAt(await createNewcomer(ids)),
      withPassword: await lookAt(await createSubscriber(ids, { form: "running", endsAt: ENDS_AT })),
      cancelled: await lookAt(await createNewcomer(ids, { form: "cancelled" })),
      oneOff: await lookAt(await createNewcomer(ids, { subscription: ONE_OFF })),
      inGrace: await lookAt(
        await createNewcomer(ids, { form: "in-grace", endsAt: after(REMINDED_AT, -MS_PER_DAY) }),
      ),
      expired: await lookAt(
        await createNewcomer(ids, { form: "expired", endsAt: after(REMINDED_AT, -MS_PER_DAY) }),
      ),
      deleted: await lookAt(await createDeleted()),
      free: await lookAt(await createNewcomer(ids, { subscription: { provider: "FREE" } })),
      manual: await lookAt(await createNewcomer(ids, { subscription: { provider: "MANUAL" } })),
    }).toEqual({
      withoutPassword: { kinds: [REMINDER], links: 1 },
      withPassword: silent,
      cancelled: silent,
      oneOff: { kinds: ["ENDS_SOON"], links: 0 },
      inGrace: { kinds: ["NO_PASSWORD"], links: 0 },
      expired: silent,
      deleted: silent,
      free: silent,
      manual: silent,
    });
  });

  it(
    "is found behind three hundred buyers with a password whose periods end sooner",
    async () => {
      const { stand } = await createNewcomer(ids);

      await createDueCrowd(
        ids,
        stand,
        Array.from({ length: CROWD }, () => after(ENDS_AT, -MS_PER_HOUR)),
        stand.onSale.price.amountCents,
      );

      expect(await remindOfEnds(REMINDED_AT)).toBe(1);
      expect(await listOwedKinds(stand.buyer.id)).toEqual([REMINDER]);
    },
    CROWD_TIMEOUT_MS,
  );
});
