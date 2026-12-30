import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  errorEventsOf,
  errorOfReply,
  listRenewals,
  readRow,
  renew,
} from "../../test/billing-run-fixtures";
import {
  challengeCharges,
  invoiceOfLastCharge,
  isAthleteLockFree,
} from "../../test/own-charge-fixtures";
import { after, createSubscriber, GRACE_MS, PERIOD_END } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("the run's own charge that the bank wants confirmed", () => {
  it.each<[string, () => Promise<void>]>([
    ["is taken", async () => undefined],
    [
      "is refused",
      async () => {
        throw await errorOfReply(400);
      },
    ],
    [
      "gets no answer",
      async () => {
        throw new TimeoutError("monobank did not answer in time");
      },
    ],
  ])("is removed at the bank once and declined as before when that %s", async (_name, answer) => {
    const { stand } = await createSubscriber(ids);
    const locks: (boolean | undefined)[] = [];

    challengeCharges(stand);
    stand.payment.hooks.onRemove = async () => {
      locks.push(await isAthleteLockFree(stand));
      await answer();
    };

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(locks).toEqual([true]);
    expect(stand.payment.calls.at(-1)).toEqual({
      method: "removePurchase",
      subject: (await invoiceOfLastCharge(stand)).providerRef,
    });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "CHALLENGE" },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(PERIOD_END, GRACE_MS),
    });
    expect(errorEventsOf(observers)).toEqual([]);
  });
});
