import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMonobankAdapter } from "../../infrastructure/payment";
import {
  jsonResponse,
  makeAdapterConfig,
} from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createDueCrowd,
  createNeighbour,
  DECLINED_BY_BANK,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";
import { listPurchases } from "../../test/storefront-fixtures";

const LONG_ITEM_MS = 100 * MS_PER_SECOND;
const LONGER_THAN_A_RUN_MS = 151 * MS_PER_SECOND;
const CHARGES_A_RUN = 100;
const REFUSALS_A_RUN = 5;
const REFUSED_AMOUNT_CENTS = 777;
const LONGER_THAN_A_CROWD_MS = 180_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createDueRows = async (
  stand: PurchaseStand,
  count: number,
  cardlessCount = 0,
): Promise<PurchaseStand[]> => {
  const rows: PurchaseStand[] = [];

  for (let place = 0; place < count; place++) {
    rows.push(
      await createNeighbour(ids, stand, {
        endsAt: after(PURCHASE_NOW, (place - count) * MS_PER_MINUTE),
        ...(place < cardlessCount ? { subscription: { cardToken: "no-cipher" } } : {}),
      }),
    );
  }

  return rows;
};

const createEndedPages = async (
  stand: PurchaseStand,
  count: number,
): Promise<InvoicedPurchase[]> => {
  const pages: InvoicedPurchase[] = [];

  for (let place = 0; place < count; place++) {
    pages.push(
      await createInvoicedPurchase(stand, {
        createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
        expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
      }),
    );
  }

  return pages;
};

const countReadsOf = ({ payment }: PurchaseStand, pages: InvoicedPurchase[]): number => {
  const asked = new Set(pages.map(({ invoice }) => invoice.providerRef));

  return payment.calls.filter(
    ({ method, subject }) => method === "fetchPurchase" && asked.has(subject),
  ).length;
};

const refuseUndocumented = createMonobankAdapter(
  makeAdapterConfig({
    fetch: async () => jsonResponse(400, { errCode: "1187", errText: "synthetic refusal" }),
  }),
).chargeStoredCard;

describe("the time of a run", () => {
  it("starts no charge after 150 seconds, and the next run takes the rest", async () => {
    const stand = await createPurchaseStand(ids);
    const rows = await createDueRows(stand, 3);

    stand.payment.hooks.onCharge = async (invoice) => {
      stand.clock.advance(LONG_ITEM_MS);
      payInvoice(invoice, stand.clock.now());
    };

    expect((await runOf(stand)).charges).toMatchObject({ paid: 2, stoppedBy: "TIME" });
    expect(countCharges(stand)).toBe(2);

    stand.clock.advance(MS_PER_HOUR);
    expect((await runOf(stand)).charges).toMatchObject({ paid: 1, stoppedBy: null });

    for (const row of rows) {
      expect(await listRenewals(row)).toMatchObject([{ stage: "PAID" }]);
    }
  });

  it("starts no question after 100 seconds, and still charges the rows behind them", async () => {
    const stand = await createPurchaseStand(ids);
    const pages = await createEndedPages(stand, 3);
    const [row] = await createDueRows(stand, 1);

    payCharges(stand);
    stand.payment.hooks.beforeFetch = async () => stand.clock.advance(MS_PER_MINUTE);

    const { questions, charges } = await runOf(stand);

    expect(questions).toMatchObject({ stoppedBy: "TIME" });
    expect(charges).toMatchObject({ paid: 1 });
    expect(countCharges(stand)).toBe(1);
    expect(countReadsOf(stand, pages)).toBe(2);
    expect(row && (await listRenewals(row))).toMatchObject([{ stage: "PAID" }]);
  });

  it("starts no charge when its questions took 150 seconds, and the next run makes it", async () => {
    const stand = await createPurchaseStand(ids);

    await createEndedPages(stand, 1);
    await createDueRows(stand, 1);
    payCharges(stand);
    stand.payment.hooks.beforeFetch = async () => stand.clock.advance(LONGER_THAN_A_RUN_MS);

    expect((await runOf(stand)).charges).toMatchObject({ paid: 0, stoppedBy: "TIME" });
    expect(countCharges(stand)).toBe(0);

    stand.payment.hooks.beforeFetch = undefined;
    stand.clock.advance(MS_PER_HOUR);
    expect((await runOf(stand)).charges).toMatchObject({ paid: 1, stoppedBy: null });
  });
});

describe("the refusals of a run", () => {
  it("end the list of charges at the fifth, and a decline does not count", async () => {
    const stand = await createPurchaseStand(ids);
    const declined = 2;
    const rows = await createDueRows(stand, declined + REFUSALS_A_RUN + 1);

    stand.payment.hooks.beforeCharge = async (input, index) => {
      if (index >= declined) {
        await refuseUndocumented(input);
      }
    };
    stand.payment.hooks.onCharge = async (invoice) =>
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);

    const { charges } = await runOf(stand);

    expect(charges).toMatchObject({ declined, unanswered: REFUSALS_A_RUN });
    expect(charges.stoppedBy).not.toBeNull();
    expect(countCharges(stand)).toBe(declined + REFUSALS_A_RUN);
    expect(await Promise.all(rows.map(async (row) => (await listRenewals(row)).length))).toEqual([
      1, 1, 1, 1, 1, 1, 1, 0,
    ]);
  });

  it("count the cards that cannot be decrypted together with the refused charges", async () => {
    const stand = await createPurchaseStand(ids);
    const unreadable = 2;
    const rows = await createDueRows(stand, REFUSALS_A_RUN + 1, unreadable);
    const last = rows.at(-1) ?? stand;

    stand.payment.hooks.beforeCharge = async (input) => {
      await refuseUndocumented(input);
    };

    expect((await runOf(stand)).charges).toMatchObject({
      notTaken: unreadable,
      unanswered: REFUSALS_A_RUN - unreadable,
    });
    expect(countCharges(stand)).toBe(REFUSALS_A_RUN - unreadable);
    expect(await listRenewals(last)).toEqual([]);
    expect(await readRow(last)).toMatchObject({ status: "ACTIVE", nextChargeAt: null });
  });
});

describe("a hundred due rows that always fail", () => {
  it.each([
    ["when their charge is applied", "app_transactions"],
    ["when their charge is recorded", "app_purchases"],
  ] as const)(
    "do not hide the row behind them longer than one run: %s",
    async (_name, table) => {
      const stand = await createPurchaseStand(ids);
      const { amountCents } = stand.onSale.price;
      const early = after(PURCHASE_NOW, -MS_PER_HOUR);

      await createDueCrowd(
        ids,
        stand,
        Array.from({ length: CHARGES_A_RUN }, () => early),
        REFUSED_AMOUNT_CENTS,
      );

      const [lastId = ""] = await createDueCrowd(ids, stand, [PURCHASE_NOW], amountCents);
      const refused = await refuseWrites({
        table,
        column: "amountCents",
        value: String(REFUSED_AMOUNT_CENTS),
      });

      payCharges(stand);

      try {
        await runOf(stand);
        await runHourly(stand, 1);

        expect(await refused.countRefused()).toBeGreaterThanOrEqual(CHARGES_A_RUN);
        expect(
          (await listPurchases(lastId)).map(({ kind, stage }) => [kind, stage]),
        ).toContainEqual(["RENEWAL", "PAID"]);
      } finally {
        await refused.allow();
      }
    },
    LONGER_THAN_A_CROWD_MS,
  );
});
