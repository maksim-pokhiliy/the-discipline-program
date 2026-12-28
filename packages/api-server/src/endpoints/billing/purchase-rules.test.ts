import { describe, expect, it } from "vitest";

import { type AlreadyPaidPlan } from "@repo/contracts/billing/purchase";
import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import {
  type CoverCandidate,
  findAlreadyPaidPlans,
  type PriceForSale,
  type ProductPlanToPay,
  purchaseKindOf,
  type SaleRefusal,
  saleRefusalOf,
} from "./purchase-rules";
import { type SubscriptionState } from "./subscription-state-machine.types";

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const GRACE_ENDS_AT = new Date("2026-10-01T11:00:00.000Z");
const MID_PERIOD = new Date("2026-09-15T12:00:00.000Z");
const IN_GRACE = new Date("2026-09-30T08:00:00.000Z");
const LONG_AFTER = new Date("2027-03-01T00:00:00.000Z");
const DELETED_AT = new Date("2026-08-01T00:00:00.000Z");

const justBefore = (instant: Date): Date => new Date(instant.getTime() - 1);

const buildState = (overrides: Partial<SubscriptionState> = {}): SubscriptionState => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  ...overrides,
});

const RENEWING = buildState();
const ONE_OFF = buildState({ autoRenew: false });
const CANCELED = buildState({ status: SubscriptionStatus.CANCELED, canceledAt: MID_PERIOD });
const PAST_DUE = buildState({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: GRACE_ENDS_AT });
const EXPIRED = buildState({ status: SubscriptionStatus.EXPIRED, endedAt: PERIOD_END });
const CANCELED_IN_GRACE = buildState({
  status: SubscriptionStatus.CANCELED,
  canceledAt: IN_GRACE,
});

type KindCase = [
  name: string,
  state: SubscriptionState | null,
  now: Date,
  kind: ReturnType<typeof purchaseKindOf>,
];

const KIND_CASES: KindCase[] = [
  ["no subscription is a new purchase", null, MID_PERIOD, "NEW"],
  ["an expired subscription is a new purchase", EXPIRED, LONG_AFTER, "NEW"],
  ["an auto-renewing one before its end is refused", RENEWING, justBefore(PERIOD_END), null],
  ["an auto-renewing one at its end is refused", RENEWING, PERIOD_END, null],
  ["an auto-renewing one long after its end is refused", RENEWING, LONG_AFTER, null],
  [
    "a one-off one a millisecond before its end is extended",
    ONE_OFF,
    justBefore(PERIOD_END),
    "EXTENSION",
  ],
  ["a one-off one at its end is a new purchase", ONE_OFF, PERIOD_END, "NEW"],
  [
    "a cancelled one a millisecond before its end is extended",
    CANCELED,
    justBefore(PERIOD_END),
    "EXTENSION",
  ],
  ["a cancelled one at its end is a new purchase", CANCELED, PERIOD_END, "NEW"],
  [
    "a past-due one a millisecond before its grace ends is paid now",
    PAST_DUE,
    justBefore(GRACE_ENDS_AT),
    "PAY_NOW",
  ],
  ["a past-due one at the end of its grace is a new purchase", PAST_DUE, GRACE_ENDS_AT, "NEW"],
  [
    "a past-due one without a grace is a new purchase",
    buildState({ status: SubscriptionStatus.PAST_DUE }),
    MID_PERIOD,
    "NEW",
  ],
  ["one cancelled in its grace is a new purchase", CANCELED_IN_GRACE, IN_GRACE, "NEW"],
];

describe("purchaseKindOf", () => {
  it.each(KIND_CASES)("%s", (_name, state, now, kind) => {
    expect(purchaseKindOf(state, now)).toBe(kind);
  });
});

type BoundPlan = PriceForSale["product"]["plans"][number];

const boundPlan = (
  delivery: BoundPlan["delivery"],
  status: BoundPlan["plan"]["status"],
  deletedAt: Date | null = null,
): BoundPlan => ({ delivery, plan: { status, deletedAt } });

const GOOD_PLAN = boundPlan("JOIN", "ACTIVE");

const priceForSale = (
  price: Partial<Omit<PriceForSale, "product">> = {},
  product: Partial<PriceForSale["product"]> = {},
): PriceForSale => ({
  amountCents: 120_000,
  currency: "UAH",
  autoRenew: true,
  isActive: true,
  ...price,
  product: { isActive: true, deletedAt: null, plans: [GOOD_PLAN], ...product },
});

type RefusalCase = [
  name: string,
  price: PriceForSale,
  isAutoRenewAsked: boolean,
  reason: SaleRefusal,
];

const REFUSALS: RefusalCase[] = [
  ["an inactive product", priceForSale({}, { isActive: false }), false, "PRODUCT_INACTIVE"],
  [
    "a soft-deleted product",
    priceForSale({}, { deletedAt: DELETED_AT }),
    false,
    "PRODUCT_INACTIVE",
  ],
  ["a product with no plan", priceForSale({}, { plans: [] }), false, "NO_PLAN"],
  [
    "a plan to join that is a draft",
    priceForSale({}, { plans: [boundPlan("JOIN", "DRAFT")] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  [
    "a plan to join that is archived",
    priceForSale({}, { plans: [boundPlan("JOIN", "ARCHIVED")] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  [
    "a plan to copy that is archived",
    priceForSale({}, { plans: [boundPlan("COPY", "ARCHIVED")] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  [
    "a plan to join that is soft-deleted",
    priceForSale({}, { plans: [boundPlan("JOIN", "ACTIVE", DELETED_AT)] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  [
    "a plan to copy that is soft-deleted",
    priceForSale({}, { plans: [boundPlan("COPY", "DRAFT", DELETED_AT)] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  [
    "one bad plan among good ones",
    priceForSale({}, { plans: [GOOD_PLAN, boundPlan("JOIN", "DRAFT"), GOOD_PLAN] }),
    false,
    "PLAN_NOT_DELIVERABLE",
  ],
  ["an inactive price", priceForSale({ isActive: false }), false, "PRICE_INACTIVE"],
  ["an amount of 0", priceForSale({ amountCents: 0 }), false, "AMOUNT_NOT_POSITIVE"],
  ["a price in USD", priceForSale({ currency: "USD" }), false, "CURRENCY_NOT_SUPPORTED"],
  ["a price in EUR", priceForSale({ currency: "EUR" }), false, "CURRENCY_NOT_SUPPORTED"],
  [
    "the auto-renewing form at a price that does not offer it",
    priceForSale({ autoRenew: false }),
    true,
    "AUTO_RENEW_NOT_OFFERED",
  ],
];

const SALES: [name: string, price: PriceForSale, isAutoRenewAsked: boolean][] = [
  ["a product with an active plan to join", priceForSale(), false],
  [
    "a product with a draft to copy",
    priceForSale({}, { plans: [boundPlan("COPY", "DRAFT")] }),
    false,
  ],
  [
    "a product with an active plan to copy",
    priceForSale({}, { plans: [boundPlan("COPY", "ACTIVE")] }),
    false,
  ],
  ["the auto-renewing form at a price that offers it", priceForSale({ autoRenew: true }), true],
  [
    "the one-period form at a price that does not offer auto-renewal",
    priceForSale({ autoRenew: false }),
    false,
  ],
];

const BROKEN_EVERYWHERE = {
  price: { amountCents: 0, currency: "USD", autoRenew: false, isActive: false },
  product: { isActive: false, plans: [] },
} satisfies {
  price: Partial<Omit<PriceForSale, "product">>;
  product: Partial<PriceForSale["product"]>;
};

const REPAIRED_IN_ORDER: [
  reason: SaleRefusal,
  price: Partial<Omit<PriceForSale, "product">>,
  product: Partial<PriceForSale["product"]>,
][] = [
  ["PRODUCT_INACTIVE", {}, {}],
  ["NO_PLAN", {}, { isActive: true }],
  ["PLAN_NOT_DELIVERABLE", {}, { isActive: true, plans: [boundPlan("JOIN", "DRAFT")] }],
  ["PRICE_INACTIVE", {}, { isActive: true, plans: [GOOD_PLAN] }],
  ["AMOUNT_NOT_POSITIVE", { isActive: true }, { isActive: true, plans: [GOOD_PLAN] }],
  [
    "CURRENCY_NOT_SUPPORTED",
    { isActive: true, amountCents: 1 },
    { isActive: true, plans: [GOOD_PLAN] },
  ],
  [
    "AUTO_RENEW_NOT_OFFERED",
    { isActive: true, amountCents: 1, currency: "UAH" },
    { isActive: true, plans: [GOOD_PLAN] },
  ],
];

describe("saleRefusalOf", () => {
  it.each(REFUSALS)("refuses %s", (_name, price, isAutoRenewAsked, reason) => {
    expect(saleRefusalOf(price, isAutoRenewAsked)).toBe(reason);
  });

  it.each(SALES)("sells %s", (_name, price, isAutoRenewAsked) => {
    expect(saleRefusalOf(price, isAutoRenewAsked)).toBeNull();
  });

  it.each(REPAIRED_IN_ORDER)(
    "names %s before every reason that comes after it",
    (reason, price, product) => {
      expect(
        saleRefusalOf(
          priceForSale(
            { ...BROKEN_EVERYWHERE.price, ...price },
            { ...BROKEN_EVERYWHERE.product, ...product },
          ),
          true,
        ),
      ).toBe(reason);
    },
  );
});

const PRODUCT_ID = "clz00000000000000000prd1";
const COVER_PRODUCT_ID = "clz00000000000000000prd2";
const SECOND_COVER_PRODUCT_ID = "clz00000000000000000prd3";
const COVER_ID = "clz00000000000000000sub1";
const SECOND_COVER_ID = "clz00000000000000000sub2";
const STRENGTH_ID = "clz00000000000000000pln1";
const RUNNING_ID = "clz00000000000000000pln2";
const GYMNASTICS_ID = "clz00000000000000000pln3";

const STRENGTH: ProductPlanToPay = { planId: STRENGTH_ID, plan: { name: "Strength" } };
const RUNNING: ProductPlanToPay = { planId: RUNNING_ID, plan: { name: "Running" } };

const cover = (planIds: string[], overrides: Partial<CoverCandidate> = {}): CoverCandidate => ({
  id: COVER_ID,
  productId: COVER_PRODUCT_ID,
  provider: "MONOBANK",
  status: "ACTIVE",
  autoRenew: false,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  product: { title: "Everything", plans: planIds.map((planId) => ({ planId })) },
  ...overrides,
});

const secondCover = (planIds: string[]): CoverCandidate =>
  cover(planIds, {
    id: SECOND_COVER_ID,
    productId: SECOND_COVER_PRODUCT_ID,
    product: { title: "Endurance", plans: planIds.map((planId) => ({ planId })) },
  });

const PAID_STRENGTH: AlreadyPaidPlan = {
  planId: STRENGTH_ID,
  planName: "Strength",
  subscriptionId: COVER_ID,
  productId: COVER_PRODUCT_ID,
  productTitle: "Everything",
};
const PAID_RUNNING: AlreadyPaidPlan = {
  ...PAID_STRENGTH,
  planId: RUNNING_ID,
  planName: "Running",
};
const RUNNING_PAID_BY_THE_SECOND: AlreadyPaidPlan = {
  planId: RUNNING_ID,
  planName: "Running",
  subscriptionId: SECOND_COVER_ID,
  productId: SECOND_COVER_PRODUCT_ID,
  productTitle: "Endurance",
};

const paidPlansOf = (subscriptions: CoverCandidate[], now: Date = MID_PERIOD): AlreadyPaidPlan[] =>
  [...findAlreadyPaidPlans([STRENGTH, RUNNING], subscriptions, PRODUCT_ID, now)].sort((a, b) =>
    `${a.planId}${a.subscriptionId}`.localeCompare(`${b.planId}${b.subscriptionId}`),
  );

const OPEN_COVERS: [name: string, overrides: Partial<CoverCandidate>, now: Date][] = [
  ["a one-off cover a millisecond before its end", {}, justBefore(PERIOD_END)],
  [
    "a cancelled cover a millisecond before its end",
    { status: "CANCELED", autoRenew: true },
    justBefore(PERIOD_END),
  ],
  [
    "a cover a millisecond before its grace ends",
    { status: "PAST_DUE", autoRenew: true, graceEndsAt: GRACE_ENDS_AT },
    justBefore(GRACE_ENDS_AT),
  ],
  ["an auto-renewing cover past its end", { autoRenew: true }, LONG_AFTER],
];

const CLOSED_COVERS: [name: string, overrides: Partial<CoverCandidate>, now: Date][] = [
  ["an expired subscription", { status: "EXPIRED" }, MID_PERIOD],
  ["a one-off subscription at its exact end", {}, PERIOD_END],
  ["a one-off subscription lapsed by the clock", {}, LONG_AFTER],
  ["a cancelled subscription at its exact end", { status: "CANCELED" }, PERIOD_END],
  [
    "a subscription at the exact end of its grace",
    { status: "PAST_DUE", autoRenew: true, graceEndsAt: GRACE_ENDS_AT },
    GRACE_ENDS_AT,
  ],
];

describe("findAlreadyPaidPlans", () => {
  it("finds nothing without subscriptions", () => {
    expect(paidPlansOf([])).toEqual([]);
  });

  it("lists every plan one subscription covers", () => {
    expect(paidPlansOf([cover([STRENGTH_ID, RUNNING_ID, GYMNASTICS_ID])])).toEqual([
      PAID_STRENGTH,
      PAID_RUNNING,
    ]);
  });

  it("lists every plan two subscriptions cover together, each with its own", () => {
    expect(paidPlansOf([cover([STRENGTH_ID]), secondCover([RUNNING_ID])])).toEqual([
      PAID_STRENGTH,
      RUNNING_PAID_BY_THE_SECOND,
    ]);
  });

  it("lists a plan once for each subscription that covers it", () => {
    expect(paidPlansOf([cover([RUNNING_ID]), secondCover([RUNNING_ID])])).toEqual([
      PAID_RUNNING,
      RUNNING_PAID_BY_THE_SECOND,
    ]);
  });

  it("lists only the shared plans of a partial overlap", () => {
    expect(paidPlansOf([cover([RUNNING_ID, GYMNASTICS_ID])])).toEqual([PAID_RUNNING]);
  });

  it.each(OPEN_COVERS)("counts %s", (_name, overrides, now) => {
    expect(paidPlansOf([cover([STRENGTH_ID], overrides)], now)).toEqual([PAID_STRENGTH]);
  });

  it.each(CLOSED_COVERS)("does not count %s", (_name, overrides, now) => {
    expect(paidPlansOf([cover([STRENGTH_ID], overrides)], now)).toEqual([]);
  });

  it.each(["FREE", "MANUAL"] as const)("does not count a %s subscription", (provider) => {
    expect(paidPlansOf([cover([STRENGTH_ID, RUNNING_ID], { provider })])).toEqual([]);
  });

  it("does not count the subscription to the same product", () => {
    expect(paidPlansOf([cover([STRENGTH_ID, RUNNING_ID], { productId: PRODUCT_ID })])).toEqual([]);
  });
});
