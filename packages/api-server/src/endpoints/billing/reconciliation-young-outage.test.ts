import { type Purchase } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { failReadsOf } from "../../test/billing-fault-fixtures";
import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { runOf } from "../../test/billing-run-fixtures";
import { type LedgerInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createInvoicedRenewal } from "../../test/renewal-fixtures";

const TO_THE_NEXT_RUN_MS = 10 * MS_PER_MINUTE;
const PAGE_OPENED_AT = after(PURCHASE_NOW, -MS_PER_DAY - 30 * MS_PER_MINUTE);
const PAGE_ENDED_AT = after(PAGE_OPENED_AT, MS_PER_HOUR);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type CreateYoung = (
  stand: PurchaseStand,
  checked: Pick<Purchase, "checkedAt">,
) => Promise<InvoicedPurchase>;

const YOUNG: [name: string, create: CreateYoung][] = [
  [
    "charges in CLAIMED",
    (stand, checked) => createInvoicedRenewal(stand, { ageMs: 3 * MS_PER_HOUR, purchase: checked }),
  ],
  [
    "charges in UNCONFIRMED",
    (stand, checked) =>
      createInvoicedRenewal(stand, {
        stage: "UNCONFIRMED",
        ageMs: 3 * MS_PER_HOUR,
        purchase: checked,
      }),
  ],
  [
    "pages opened more than a day ago",
    (stand, checked) =>
      createInvoicedPurchase(stand, {
        createdAt: PAGE_OPENED_AT,
        expiresAt: PAGE_ENDED_AT,
        ...checked,
      }),
  ],
];

const countReadsOf = ({ payment }: PurchaseStand, { providerRef }: LedgerInvoice): number =>
  payment.calls.filter(({ subject }) => subject === providerRef).length;

describe("two young questions, the first of which always meets an outage", () => {
  it.each(YOUNG)("reach the second in the next run: %s", async (_name, create) => {
    const stand = await createPurchaseStand(ids);
    const neighbour = { ...stand, buyer: await createTrackedBuyer(ids) };
    const first = await create(stand, { checkedAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR) });
    const second = await create(neighbour, { checkedAt: after(PURCHASE_NOW, -MS_PER_HOUR) });

    failReadsOf(stand, first.invoice, new TimeoutError());

    expect((await runOf(stand)).questions).toMatchObject({ stoppedBy: "OUTAGE" });
    expect(countReadsOf(stand, second.invoice)).toBe(0);

    stand.clock.advance(TO_THE_NEXT_RUN_MS);
    await runOf(stand);

    expect(countReadsOf(stand, second.invoice)).toBe(1);
  });
});

describe("a young page that a person has", () => {
  it("is asked again in the next run after an outage and not a day later", async () => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand, {
      createdAt: PAGE_OPENED_AT,
      expiresAt: PAGE_ENDED_AT,
    });

    await cleanupRaw.purchase.update({
      where: { id: purchase.id },
      data: { stage: "UNCONFIRMED", failureCode: "NO_END" },
    });
    failReadsOf(stand, invoice, new TimeoutError());
    await runOf(stand);
    stand.clock.advance(TO_THE_NEXT_RUN_MS);
    await runOf(stand);

    expect(countReadsOf(stand, invoice)).toBe(2);
  });
});
