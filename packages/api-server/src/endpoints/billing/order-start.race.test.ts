import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  cleanupOrderFixtures,
  createLink,
  createOrderStand,
  findAccount,
  listLinksOf,
  listOrdersFor,
  newEmail,
} from "../../test/order-fixtures";
import { requestOf, secretOf } from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { after, createRenewingSubscription } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("two starts for one address at the same time", () => {
  it("give two orders, two pages and two secrets, and no account", async () => {
    const stand = await createOrderStand(ids);
    const request = requestOf(stand, { email: newEmail() });
    const answers = await Promise.all([stand.orders.start(request), stand.orders.start(request)]);
    const { invoices } = stand.payment;

    expect(answers).toMatchObject([{ outcome: "PAGE" }, { outcome: "PAGE" }]);
    expect(new Set(answers.map((answer) => "pageUrl" in answer && answer.pageUrl))).toEqual(
      new Set(invoices.map(({ pageUrl }) => pageUrl)),
    );
    expect(new Set(invoices.map(secretOf)).size).toBe(2);
    expect(await listOrdersFor(stand)).toMatchObject([
      { stage: "OPEN", email: request.email },
      { stage: "OPEN", email: request.email },
    ]);
    expect(await findAccount(request.email)).toBeNull();
  });

  it("bring one letter to an athlete who cannot be sold to, when one is left of the day", async () => {
    const stand = await createOrderStand(ids);
    const { buyer, clock } = stand;

    await createRenewingSubscription(stand, { form: "running" });
    await createLink(buyer.id, { createdAt: after(clock.now(), -2 * MS_PER_HOUR) });
    await createLink(buyer.id, { createdAt: after(clock.now(), -MS_PER_HOUR) });

    const request = requestOf(stand, { email: buyer.email });

    expect(await Promise.all([stand.orders.start(request), stand.orders.start(request)])).toEqual([
      { outcome: "SET_PASSWORD" },
      { outcome: "SET_PASSWORD" },
    ]);
    expect(await listOwedEmails(buyer.id)).toHaveLength(1);
    expect(await listLinksOf(buyer.id)).toHaveLength(3);
    expect(await listOrdersFor(stand)).toEqual([]);
  });
});
