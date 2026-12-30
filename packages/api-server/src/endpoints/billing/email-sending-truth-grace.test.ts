import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf, readRow, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import { keysSentBy, listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";
import { archiveProgram } from "../../test/upcoming-end-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type AccessEnd = (subscriber: Subscriber) => Promise<unknown>;

const cancel: AccessEnd = ({ stand, subscription }) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const refund: AccessEnd = async ({ stand, ...paid }) => {
  refundInvoice(paid.invoice, stand.clock.now());
  await settleByMessage(stand, paid);
};

const ENDS_AT_ONCE: [name: string, end: AccessEnd, status: string, owedAfterwards: string[]][] = [
  ["a cancel", cancel, "CANCELED", ["CANCELED"]],
  ["a full refund", refund, "EXPIRED", []],
];

describe("a program told closed in the grace, whose email has not gone out", () => {
  it.each(ENDS_AT_ONCE)(
    "lapses unsent and without an error after %s, before the end it tells",
    async (_name, end, status, owedAfterwards) => {
      const subscriber = await createSubscriber(ids, { form: "in-grace" });
      const { stand, subscription } = subscriber;
      const silent = createFakeEmail();
      const mail = createFakeEmail();
      const keyOfNotice = `program-closed:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`;

      silent.answerAlways(failedWith(500, "internal_server_error"));
      await archiveProgram(subscriber);
      await runOf(stand, silent);
      stand.clock.advance(MS_PER_HOUR);
      await end(subscriber);

      const ended = await readRow(stand);
      const told = errorEventsOf(observers).length;

      await runOf(stand, mail);

      const emails = await listEmailsOf(stand.buyer.id);

      expect(emails.map(({ kind, outcome }) => [kind, outcome])).toEqual([
        ["PROGRAM_CLOSED", "LAPSED"],
        ...owedAfterwards.map((kind) => [kind, "SENT"]),
      ]);
      expect(keysSentBy(silent)).toEqual([keyOfNotice]);
      expect(keysSentBy(mail)).not.toContain(keyOfNotice);
      expect(errorEventsOf(observers).slice(told)).toEqual([]);
      expect(ended).toMatchObject({ status });
    },
  );
});
