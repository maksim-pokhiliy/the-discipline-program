import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { declineCharges, payCharges } from "../../test/billing-run-fixtures";
import {
  closeSiteLanguages,
  listLetterRows,
  openSiteLanguage,
  setLanguage,
  translateProgram,
  UKRAINIAN_TITLE,
} from "../../test/buyer-language-fixtures";
import {
  cleanupOrderFixtures,
  createAccount,
  createOrderStand,
  createOrderStandWithoutPassword,
} from "../../test/order-fixtures";
import { buyAsAthlete, openOrder, payOrder } from "../../test/order-flows";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createRenewingSubscription,
  enrollSubscriber,
  GRACE_MS,
  type RenewingOptions,
  REPEAT_MS,
} from "../../test/renewal-fixtures";
import { archiveSoldPlan, runAt } from "../../test/upcoming-end-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
  await closeSiteLanguages();
});

const createUkrainianReader = async (options?: RenewingOptions) => {
  const stand = await createPurchaseStand(ids);

  await openSiteLanguage();
  await translateProgram(stand);
  await setLanguage(stand.buyer.id, "uk");

  if (options === undefined) {
    return { stand, subscriptionId: "" };
  }

  const { subscription } = await createRenewingSubscription(stand, options);

  await enrollSubscriber(ids, stand, subscription.id);

  return { stand, subscriptionId: subscription.id };
};

type Way = {
  options?: RenewingOptions;
  go: (stand: PurchaseStand, id: string) => Promise<unknown>;
};

const now = PURCHASE_NOW;

const WAYS: Record<string, Way> = {
  ACTIVE: { go: (stand) => buyAsAthlete(stand) },
  RENEWED: {
    options: { form: "due" },
    go: async (stand) => {
      payCharges(stand);
      await runAt(stand, now);
    },
  },
  CHARGE_FAILED: {
    options: { form: "due" },
    go: async (stand) => {
      declineCharges(stand);
      await runAt(stand, now);
    },
  },
  LAST_DAY: {
    options: { form: "in-grace", endsAt: after(now, -REPEAT_MS) },
    go: async (stand) => {
      declineCharges(stand);
      await runAt(stand, now);
    },
  },
  CLOSED: {
    options: { form: "in-grace", endsAt: after(now, -GRACE_MS - MS_PER_HOUR) },
    go: (stand) => runAt(stand, now),
  },
  CANCELED: {
    options: { form: "running" },
    go: (stand, id) =>
      createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, id),
  },
  ENDS_SOON: {
    options: {
      form: "running",
      endsAt: after(now, 2 * MS_PER_DAY),
      subscription: { autoRenew: false, cardToken: null },
    },
    go: (stand) => runAt(stand, now),
  },
  PROGRAM_CLOSED: {
    options: { form: "due" },
    go: async (stand) => {
      await archiveSoldPlan(stand);
      await runAt(stand, now);
    },
  },
};

describe("a letter that is owed to a reader of Ukrainian", () => {
  it.each(Object.entries(WAYS))(
    "is fixed in his language with the title of that language: %s",
    async (kind, { options, go }) => {
      const { stand, subscriptionId } = await createUkrainianReader(options);

      await go(stand, subscriptionId);

      expect(await listLetterRows(stand.buyer.id)).toEqual([
        { kind, locale: "uk", title: UKRAINIAN_TITLE },
      ]);
    },
  );

  it("is so when it carries a link to set the password", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await openSiteLanguage();
    await translateProgram(stand);
    await setLanguage(stand.buyer.id, "uk");
    await buyAsAthlete(stand);

    expect(await listLetterRows(stand.buyer.id)).toEqual([
      { kind: "ACTIVE", locale: "uk", title: UKRAINIAN_TITLE },
    ]);
  });
});

const TITLES: [name: string, prepare: (stand: PurchaseStand) => Promise<unknown>][] = [
  [
    "the translation is hidden",
    async (stand) => {
      await openSiteLanguage();
      await translateProgram(stand, { isActive: false });
    },
  ],
  ["there is no translation", () => openSiteLanguage()],
  [
    "the site has switched the language off",
    async (stand) => {
      await openSiteLanguage({ isEnabled: false });
      await translateProgram(stand);
    },
  ],
  ["the site does not have the language", async () => undefined],
];

describe("the title in a Ukrainian letter", () => {
  it.each(TITLES)("is the English one when %s", async (_name, prepare) => {
    const stand = await createOrderStand(ids);

    await prepare(stand);
    await setLanguage(stand.buyer.id, "uk");
    await buyAsAthlete(stand);

    expect(await listLetterRows(stand.buyer.id)).toEqual([
      { kind: "ACTIVE", locale: "uk", title: stand.onSale.product.title },
    ]);
  });
});

describe("a letter that is owed to a reader of English", () => {
  it.each([
    ["his account says so", "en"],
    ["his account names no language", null],
    ["the letters have no words for his language", "pl"],
  ])("is English with the English title when %s", async (_name, locale) => {
    const stand = await createOrderStand(ids);

    await openSiteLanguage();
    await openSiteLanguage({ code: "pl", name: "Polski", sortOrder: 2 });
    await translateProgram(stand);
    await translateProgram(stand, { locale: "pl", title: "Tytuł programu" });
    await setLanguage(stand.buyer.id, locale);
    await buyAsAthlete(stand);

    expect(await listLetterRows(stand.buyer.id)).toEqual([
      { kind: "ACTIVE", locale: "en", title: stand.onSale.product.title },
    ]);
  });
});

describe("a letter that is asked for again", () => {
  it("takes the language and the title of that moment, and the old one keeps its own", async () => {
    const stand = await createOrderStand(ids);
    const { id, email } = await createAccount(ids);

    await openSiteLanguage();
    await translateProgram(stand);
    await setLanguage(id, "uk");

    const opened = await openOrder(stand, { email, locale: "uk" });

    await payOrder(stand, opened);
    await setLanguage(id, "en");
    stand.clock.advance(MS_PER_HOUR);
    await stand.orders.sendLetter(opened.secret);

    expect(await listLetterRows(id)).toEqual([
      { kind: "ACTIVE", locale: "uk", title: UKRAINIAN_TITLE },
      { kind: "ACTIVE", locale: "en", title: stand.onSale.product.title },
    ]);
  });
});
