import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  jsonResponse,
  makeChargeReply,
  OK_STATUS,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import {
  answerChargesWith,
  CONFIGURATION_REFUSALS,
  countCharges,
  errorEventsOf,
  failCharges,
  isOpenAt,
  listRenewals,
  OUTAGES,
  payCharges,
  readRow,
  renew,
  runHourly,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import type { PurchaseStand } from "../../test/purchase-stand";
import { createSubscriber, type Subscriber } from "../../test/renewal-fixtures";

const HOURS_BEFORE_THE_ANSWER_IS_DUE = 23;
const HOURS_TO_THE_NEXT_CHARGE = 25;
const BANK_CODE = "1187";
const BANK_WORDS = "SYNTHETIC BANK WORDS";
const REFUSED_STATUSES = [400, 404, 405, 409];

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const expectRowUntouched = async ({ stand, subscription }: Subscriber): Promise<void> => {
  const row = await readRow(stand);

  expect(withoutPause(row)).toEqual(withoutPause(subscription));
  expect(isOpenAt(row, stand.clock.now())).toBe(true);
};

const answerWithRefusal = (stand: PurchaseStand, status: number, errCode: string): void =>
  answerChargesWith(stand, async () =>
    jsonResponse(status, { errCode, errText: "synthetic refusal" }),
  );

const errorsAbout = (recordId: string): string[] =>
  observers.lines
    .filter(({ level, data }) => level === "error" && textOf(data).includes(recordId))
    .map(({ message }) => message);

describe("a charge that got no answer", () => {
  it.each([...OUTAGES, UNREADABLE_ANSWER])(
    "is not repeated and changes nothing after %s",
    async (_name, toError) => {
      const subscriber = await createSubscriber(ids);
      const { stand } = subscriber;

      failCharges(stand, await toError());

      expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED", providerRef: null }]);
      await expectRowUntouched(subscriber);

      await runHourly(stand, HOURS_BEFORE_THE_ANSWER_IS_DUE);

      expect(countCharges(stand)).toBe(1);
      expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED" }]);
      await expectRowUntouched(subscriber);
    },
  );

  it("stays unanswered while its invoice is still in progress", async () => {
    const subscriber = await createSubscriber(ids);
    const { stand } = subscriber;

    stand.payment.hooks.onCharge = async () => undefined;

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLAIMED", providerRef: stand.payment.invoices.at(-1)?.providerRef },
    ]);
    await expectRowUntouched(subscriber);
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("a charge that Monobank refuses because of our configuration", () => {
  it.each(CONFIGURATION_REFUSALS)(
    "is not taken and opens no grace after %s",
    async (name, toError) => {
      const subscriber = await createSubscriber(ids);
      const { stand } = subscriber;

      failCharges(stand, await toError());

      expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
      expect(await listRenewals(stand)).toMatchObject([
        { stage: "CLOSED", failureCode: name.replace("a ", "HTTP_") },
      ]);
      await expectRowUntouched(subscriber);
      expect(errorEventsOf(observers)).toHaveLength(1);
    },
  );
});

describe("a charge that is refused in a shape nobody documented", () => {
  it.each(REFUSED_STATUSES)("is unknown and no decline after a %i", async (status) => {
    const subscriber = await createSubscriber(ids);
    const { stand } = subscriber;

    answerWithRefusal(stand, status, BANK_CODE);

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    const [record] = await listRenewals(stand);

    expect(record).toMatchObject({
      stage: "CLAIMED",
      failureCode: expect.stringContaining(`HTTP_${status}`),
    });
    expect(record?.failureCode).toContain(BANK_CODE);
    await expectRowUntouched(subscriber);

    const [line] = observers.linesOf("billing.renewal.refused");

    expect(errorEventsOf(observers)).toEqual(["billing.renewal.refused"]);
    expect(textOf(line?.data)).toContain(record?.id);
    expect(textOf(line?.data)).toContain(String(status));
    expect(textOf(line?.data)).toContain(BANK_CODE);
  });

  it("is told of once, also when its record is closed and the next one is charged", async () => {
    const { stand } = await createSubscriber(ids);

    answerWithRefusal(stand, 400, BANK_CODE);

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    stand.payment.hooks.beforeCharge = undefined;
    payCharges(stand);
    await runHourly(stand, HOURS_TO_THE_NEXT_CHARGE);

    const [refused, next] = await listRenewals(stand);

    expect(refused).toMatchObject({ stage: "CLOSED" });
    expect(next).toMatchObject({ stage: "PAID" });
    expect(countCharges(stand)).toBe(2);
    expect(errorsAbout(refused?.id ?? "")).toEqual(["billing.renewal.refused"]);
  });

  it("stores and logs no words of the bank in place of its code", async () => {
    const { stand } = await createSubscriber(ids);

    answerWithRefusal(stand, 400, BANK_WORDS);

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    const records = await listRenewals(stand);

    expect(records).toMatchObject([
      { stage: "CLAIMED", failureCode: expect.stringContaining("HTTP_400") },
    ]);
    expect(textOf(records)).not.toContain(BANK_WORDS);
    expect(textOf(observers.lines)).not.toContain(BANK_WORDS);
  });
});

describe("a charge that never leaves us", () => {
  it("is not taken when the stored card cannot be decrypted", async () => {
    const subscriber = await createSubscriber(ids, { subscription: { cardToken: "no-cipher" } });
    const { stand } = subscriber;

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "CARD_UNREADABLE" },
    ]);
    expect(countCharges(stand)).toBe(0);
    await expectRowUntouched(subscriber);
    expect(errorEventsOf(observers)).toHaveLength(1);
  });

  it("is not taken when our own schema refuses the request", async () => {
    const subscriber = await createSubscriber(ids, { onSale: { product: { title: "" } } });
    const { stand } = subscriber;
    const send = vi.fn<typeof fetch>(async () => jsonResponse(OK_STATUS, makeChargeReply()));

    answerChargesWith(stand, send);

    expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "REQUEST_INVALID" },
    ]);
    expect(send).not.toHaveBeenCalled();
    await expectRowUntouched(subscriber);
    expect(errorEventsOf(observers)).toHaveLength(1);
  });
});
