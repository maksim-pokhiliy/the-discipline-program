import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BillingProvider,
  type Subscription,
  SubscriptionStatus,
} from "@repo/contracts/billing/subscription";

import { applySubscriptionEvent } from "./subscription-state-machine";
import {
  type SubscriptionEvent,
  type SubscriptionRefusal,
  type SubscriptionState,
} from "./subscription-state-machine.types";

const MS_PER_HOUR = 3_600_000;
const GRACE_MS = 48 * MS_PER_HOUR;

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const MID_PERIOD = new Date("2026-09-15T12:00:00.000Z");
const DECLINED_AT = new Date("2026-09-29T11:00:00.000Z");
const GRACE_ENDS_AT = new Date("2026-10-01T11:00:00.000Z");
const IN_GRACE = new Date("2026-09-30T08:00:00.000Z");
const AFTER_GRACE = new Date("2026-10-04T08:00:00.000Z");
const NEXT_START = new Date("2026-10-01T10:00:00.000Z");
const NEXT_END = new Date("2026-10-29T10:00:00.000Z");
const LONG_AFTER = new Date("2027-03-01T00:00:00.000Z");
const LEFTOVER = new Date("2025-01-15T00:00:00.000Z");

const at = (instant: Date, shiftMs: number): Date => new Date(instant.getTime() + shiftMs);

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
const PAST_DUE = buildState({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: GRACE_ENDS_AT });
const PAST_DUE_WITHOUT_GRACE = buildState({ status: SubscriptionStatus.PAST_DUE });
const CANCELED = buildState({ status: SubscriptionStatus.CANCELED, canceledAt: MID_PERIOD });
const CANCELED_IN_GRACE = buildState({
  status: SubscriptionStatus.CANCELED,
  canceledAt: IN_GRACE,
});
const EXPIRED = buildState({
  status: SubscriptionStatus.EXPIRED,
  canceledAt: MID_PERIOD,
  endedAt: PERIOD_END,
});

const purchase = (
  overrides: Partial<Extract<SubscriptionEvent, { kind: "purchase-paid" }>> = {},
): SubscriptionEvent => ({
  kind: "purchase-paid",
  paidAt: overrides.periodStart ?? NEXT_START,
  periodStart: NEXT_START,
  periodEnd: NEXT_END,
  autoRenew: false,
  ...overrides,
});

const renewal = (
  overrides: Partial<Extract<SubscriptionEvent, { kind: "renewal-paid" }>> = {},
): SubscriptionEvent => ({
  kind: "renewal-paid",
  paidAt: IN_GRACE,
  periodStart: PERIOD_END,
  periodEnd: NEXT_END,
  ...overrides,
});

const declined = (declinedAt: Date): SubscriptionEvent => ({
  kind: "renewal-declined",
  declinedAt,
});
const graceEnded = (now: Date): SubscriptionEvent => ({ kind: "grace-ended", now });
const cancel = (canceledAt: Date): SubscriptionEvent => ({ kind: "cancel-requested", canceledAt });
const periodEnded = (now: Date): SubscriptionEvent => ({ kind: "period-ended", now });

type AppliedCase = [
  name: string,
  state: SubscriptionState | null,
  event: SubscriptionEvent,
  next: SubscriptionState,
];

const APPLIED: AppliedCase[] = [
  [
    "a first purchase opens an auto-renewing subscription",
    null,
    purchase({ autoRenew: true }),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: true,
      currentPeriodStart: NEXT_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "a first purchase opens a one-off subscription",
    null,
    purchase({ autoRenew: false }),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: false,
      currentPeriodStart: NEXT_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "a paid renewal moves an auto-renewing subscription to the next period",
    RENEWING,
    renewal(),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: true,
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "a declined renewal opens the grace",
    RENEWING,
    declined(DECLINED_AT),
    {
      status: SubscriptionStatus.PAST_DUE,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: GRACE_ENDS_AT,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "a cancel keeps the period of an auto-renewing subscription",
    RENEWING,
    cancel(MID_PERIOD),
    {
      status: SubscriptionStatus.CANCELED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: MID_PERIOD,
      endedAt: null,
    },
  ],
  [
    "a cancel keeps the period of a one-off subscription",
    ONE_OFF,
    cancel(MID_PERIOD),
    {
      status: SubscriptionStatus.CANCELED,
      autoRenew: false,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: MID_PERIOD,
      endedAt: null,
    },
  ],
  [
    "the end of the period expires a one-off subscription",
    ONE_OFF,
    periodEnded(AFTER_GRACE),
    {
      status: SubscriptionStatus.EXPIRED,
      autoRenew: false,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: PERIOD_END,
    },
  ],
  [
    "a renewal paid inside the grace reactivates a past-due subscription",
    PAST_DUE,
    renewal({ periodStart: NEXT_START }),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: true,
      currentPeriodStart: NEXT_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "the end of the grace expires a past-due subscription",
    PAST_DUE,
    graceEnded(AFTER_GRACE),
    {
      status: SubscriptionStatus.EXPIRED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: GRACE_ENDS_AT,
    },
  ],
  [
    "a cancel in the grace closes a past-due subscription",
    PAST_DUE,
    cancel(IN_GRACE),
    {
      status: SubscriptionStatus.CANCELED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: IN_GRACE,
      endedAt: null,
    },
  ],
  [
    "a purchase revives a cancelled subscription in the form bought now",
    CANCELED,
    purchase({ autoRenew: false }),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: false,
      currentPeriodStart: NEXT_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "the end of the period expires a subscription cancelled before it",
    CANCELED,
    periodEnded(AFTER_GRACE),
    {
      status: SubscriptionStatus.EXPIRED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: MID_PERIOD,
      endedAt: PERIOD_END,
    },
  ],
  [
    "the end of the period dates a subscription cancelled in the grace by its cancel",
    CANCELED_IN_GRACE,
    periodEnded(AFTER_GRACE),
    {
      status: SubscriptionStatus.EXPIRED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: null,
      canceledAt: IN_GRACE,
      endedAt: IN_GRACE,
    },
  ],
  [
    "a purchase revives an expired subscription in the form bought now",
    EXPIRED,
    purchase({ autoRenew: false }),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: false,
      currentPeriodStart: NEXT_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "one-off, a renewal of the next period",
    ONE_OFF,
    renewal(),
    {
      status: SubscriptionStatus.ACTIVE,
      autoRenew: false,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: null,
      endedAt: null,
    },
  ],
  [
    "cancelled, a renewal of the next period",
    CANCELED,
    renewal(),
    {
      status: SubscriptionStatus.CANCELED,
      autoRenew: true,
      currentPeriodStart: PERIOD_START,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: MID_PERIOD,
      endedAt: null,
    },
  ],
  [
    "expired, a renewal of the next period",
    EXPIRED,
    renewal(),
    {
      status: SubscriptionStatus.CANCELED,
      autoRenew: true,
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_END,
      graceEndsAt: null,
      canceledAt: MID_PERIOD,
      endedAt: null,
    },
  ],
];

type AppliedToARowCase = [
  name: string,
  state: SubscriptionState,
  event: SubscriptionEvent,
  next: SubscriptionState,
];

const APPLIED_TO_A_ROW = APPLIED.flatMap(([name, state, event, next]): AppliedToARowCase[] =>
  state === null ? [] : [[name, state, event, next]],
);

type RefusedCase = [
  name: string,
  state: SubscriptionState | null,
  event: SubscriptionEvent,
  reason: SubscriptionRefusal,
];

const STALE_PURCHASE = purchase({ periodStart: PERIOD_START, periodEnd: PERIOD_END });
const STALE_RENEWAL = renewal({ periodStart: PERIOD_START, periodEnd: PERIOD_END });

const REFUSED: RefusedCase[] = [
  ["no row, a paid renewal", null, renewal(), "UNAPPLIED_PAYMENT"],
  ["no row, a declined renewal", null, declined(DECLINED_AT), "NO_TRANSITION"],
  ["no row, the end of the grace", null, graceEnded(AFTER_GRACE), "NO_TRANSITION"],
  ["no row, a cancel", null, cancel(MID_PERIOD), "NO_TRANSITION"],
  ["no row, the end of the period", null, periodEnded(AFTER_GRACE), "NO_TRANSITION"],

  ["auto-renewing, a repeated purchase", RENEWING, STALE_PURCHASE, "STALE"],
  ["auto-renewing, a purchase of a later period", RENEWING, purchase(), "UNAPPLIED_PAYMENT"],
  ["auto-renewing, a repeated renewal", RENEWING, STALE_RENEWAL, "STALE"],
  ["auto-renewing, a decline inside the period", RENEWING, declined(MID_PERIOD), "STALE"],
  ["auto-renewing, the end of the grace", RENEWING, graceEnded(AFTER_GRACE), "NO_TRANSITION"],
  [
    "auto-renewing, the end of the period before it came",
    RENEWING,
    periodEnded(MID_PERIOD),
    "NO_TRANSITION",
  ],
  [
    "auto-renewing, the end of the period after it came",
    RENEWING,
    periodEnded(AFTER_GRACE),
    "NO_TRANSITION",
  ],

  ["one-off, a repeated purchase", ONE_OFF, STALE_PURCHASE, "STALE"],
  ["one-off, a purchase of a later period", ONE_OFF, purchase(), "UNAPPLIED_PAYMENT"],
  ["one-off, a repeated renewal", ONE_OFF, STALE_RENEWAL, "STALE"],
  ["one-off, a decline inside the period", ONE_OFF, declined(MID_PERIOD), "STALE"],
  ["one-off, a decline after the period", ONE_OFF, declined(DECLINED_AT), "NO_TRANSITION"],
  ["one-off, the end of the grace", ONE_OFF, graceEnded(AFTER_GRACE), "NO_TRANSITION"],
  ["one-off, the end of the period before it came", ONE_OFF, periodEnded(MID_PERIOD), "NOT_DUE"],

  ["past due, a repeated purchase", PAST_DUE, STALE_PURCHASE, "STALE"],
  ["past due, a purchase of a later period", PAST_DUE, purchase(), "UNAPPLIED_PAYMENT"],
  ["past due, a repeated renewal", PAST_DUE, STALE_RENEWAL, "STALE"],
  [
    "past due, a renewal paid after the grace",
    PAST_DUE,
    renewal({ paidAt: AFTER_GRACE }),
    "UNAPPLIED_PAYMENT",
  ],
  [
    "past due, a repeated renewal paid after the grace",
    PAST_DUE,
    renewal({ paidAt: AFTER_GRACE, periodStart: PERIOD_START, periodEnd: PERIOD_END }),
    "STALE",
  ],
  [
    "past due without a grace, a paid renewal",
    PAST_DUE_WITHOUT_GRACE,
    renewal(),
    "UNAPPLIED_PAYMENT",
  ],
  ["past due, a second decline", PAST_DUE, declined(IN_GRACE), "STALE"],
  ["past due, the end of the grace before it came", PAST_DUE, graceEnded(IN_GRACE), "NOT_DUE"],
  ["past due, the end of the period", PAST_DUE, periodEnded(AFTER_GRACE), "NO_TRANSITION"],

  ["cancelled, a repeated purchase", CANCELED, STALE_PURCHASE, "STALE"],
  ["cancelled, a repeated renewal", CANCELED, STALE_RENEWAL, "STALE"],
  ["cancelled, a declined renewal", CANCELED, declined(DECLINED_AT), "NO_TRANSITION"],
  ["cancelled, the end of the grace", CANCELED, graceEnded(AFTER_GRACE), "NO_TRANSITION"],
  ["cancelled, a second cancel", CANCELED, cancel(IN_GRACE), "STALE"],
  ["cancelled, the end of the period before it came", CANCELED, periodEnded(MID_PERIOD), "NOT_DUE"],

  ["expired, a repeated purchase", EXPIRED, STALE_PURCHASE, "STALE"],
  ["expired, a repeated renewal", EXPIRED, STALE_RENEWAL, "STALE"],
  ["expired, a declined renewal", EXPIRED, declined(DECLINED_AT), "NO_TRANSITION"],
  ["expired, the end of the grace", EXPIRED, graceEnded(AFTER_GRACE), "STALE"],
  ["expired, a cancel", EXPIRED, cancel(IN_GRACE), "NO_TRANSITION"],
  ["expired, the end of the period", EXPIRED, periodEnded(AFTER_GRACE), "STALE"],
];

const applied = (state: SubscriptionState | null, event: SubscriptionEvent): SubscriptionState => {
  const transition = applySubscriptionEvent(state, event);

  if (transition.kind !== "applied") {
    throw new Error(`expected ${event.kind} to be applied, got ${transition.reason}`);
  }

  return transition.next;
};

const outcomeOf = (state: SubscriptionState | null, event: SubscriptionEvent): string => {
  const transition = applySubscriptionEvent(state, event);

  return transition.kind === "applied" ? transition.next.status : transition.reason;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("applySubscriptionEvent transitions", () => {
  it.each(APPLIED)("%s", (_name, state, event, next) => {
    expect(applySubscriptionEvent(state, event)).toStrictEqual({ kind: "applied", next });
  });

  it.each(APPLIED_TO_A_ROW)(
    "sets every date anew over leftovers: %s",
    (_name, row, event, next) => {
      const keepsCancel =
        row.status === SubscriptionStatus.CANCELED || row.status === SubscriptionStatus.EXPIRED;
      const state: SubscriptionState = {
        ...row,
        endedAt: LEFTOVER,
        graceEndsAt: row.status === SubscriptionStatus.PAST_DUE ? row.graceEndsAt : LEFTOVER,
        canceledAt: keepsCancel ? row.canceledAt : LEFTOVER,
      };

      expect(applySubscriptionEvent(state, event)).toStrictEqual({ kind: "applied", next });
    },
  );

  it.each(APPLIED_TO_A_ROW)(
    "returns the seven fields of the state for a whole subscription: %s",
    (_name, row, event, next) => {
      const subscription: Subscription = {
        id: "clz00000000000000000sub1",
        userId: "clz00000000000000000usr1",
        productId: "clz00000000000000000prd1",
        priceId: null,
        provider: BillingProvider.MANUAL,
        createdAt: PERIOD_START,
        updatedAt: PERIOD_START,
        ...row,
      };

      expect(applySubscriptionEvent(subscription, event)).toStrictEqual({ kind: "applied", next });
    },
  );
});

describe("applySubscriptionEvent refusals", () => {
  it.each(REFUSED)("%s", (_name, state, event, reason) => {
    expect(applySubscriptionEvent(state, event)).toStrictEqual({ kind: "refused", reason });
  });
});

describe("applySubscriptionEvent boundaries", () => {
  it.each([
    ["a one-off subscription", ONE_OFF],
    ["a cancelled subscription", CANCELED],
  ])("ends the period of %s at its last instant and not a millisecond before", (_name, state) => {
    expect(outcomeOf(state, periodEnded(at(PERIOD_END, -1)))).toBe("NOT_DUE");
    expect(outcomeOf(state, periodEnded(PERIOD_END))).toBe(SubscriptionStatus.EXPIRED);
  });

  it("ends the grace at its last instant and not a millisecond before", () => {
    expect(outcomeOf(PAST_DUE, graceEnded(at(GRACE_ENDS_AT, -1)))).toBe("NOT_DUE");
    expect(outcomeOf(PAST_DUE, graceEnded(GRACE_ENDS_AT))).toBe(SubscriptionStatus.EXPIRED);
  });

  it("takes a renewal paid a millisecond before the grace ends and not at its end", () => {
    expect(outcomeOf(PAST_DUE, renewal({ paidAt: at(GRACE_ENDS_AT, -1) }))).toBe(
      SubscriptionStatus.ACTIVE,
    );
    expect(outcomeOf(PAST_DUE, renewal({ paidAt: GRACE_ENDS_AT }))).toBe("UNAPPLIED_PAYMENT");
  });

  it.each([
    ["an auto-renewing subscription", RENEWING],
    ["a past-due subscription", PAST_DUE],
  ])("takes a renewal of %s that starts at the period end and not earlier", (_name, state) => {
    expect(outcomeOf(state, renewal({ periodStart: PERIOD_END }))).toBe(SubscriptionStatus.ACTIVE);
    expect(outcomeOf(state, renewal({ periodStart: at(PERIOD_END, -1) }))).toBe("STALE");
  });

  it("takes a decline at the period end and not a millisecond before", () => {
    expect(outcomeOf(RENEWING, declined(PERIOD_END))).toBe(SubscriptionStatus.PAST_DUE);
    expect(outcomeOf(RENEWING, declined(at(PERIOD_END, -1)))).toBe("STALE");
  });

  it.each([
    ["a cancelled subscription", CANCELED],
    ["an expired subscription", EXPIRED],
  ])("takes a purchase over %s that starts at the period end and not earlier", (_name, state) => {
    expect(outcomeOf(state, purchase({ periodStart: at(PERIOD_END, -1) }))).toBe("STALE");
    expect(outcomeOf(state, purchase({ periodStart: PERIOD_END }))).toBe(SubscriptionStatus.ACTIVE);
  });

  it.each([
    ["spring", "2026-03-07T10:00:00.000Z"],
    ["autumn", "2026-10-31T10:00:00.000Z"],
  ])("gives 48 hours of grace across the %s clock change", (_season, declinedIso) => {
    vi.stubEnv("TZ", "America/New_York");

    const declinedAt = new Date(declinedIso);
    const state = buildState({
      currentPeriodStart: at(declinedAt, -GRACE_MS),
      currentPeriodEnd: declinedAt,
    });
    const expectedEnd = at(declinedAt, GRACE_MS);

    expect(expectedEnd.getTimezoneOffset()).not.toBe(declinedAt.getTimezoneOffset());
    expect(applied(state, declined(declinedAt)).graceEndsAt).toEqual(expectedEnd);
  });
});

describe("applySubscriptionEvent repeats and late events", () => {
  it.each(APPLIED)("refuses the same event a second time as stale: %s", (_name, state, event) => {
    expect(applySubscriptionEvent(applied(state, event), event)).toStrictEqual({
      kind: "refused",
      reason: "STALE",
    });
  });

  it("does not revive a subscription by a purchase replayed after its cancel", () => {
    const bought = applied(null, purchase());
    const cancelled = applied(bought, cancel(at(NEXT_START, MS_PER_HOUR)));

    expect(outcomeOf(cancelled, purchase())).toBe("STALE");
  });

  it("does not revive a subscription by a purchase replayed after its expiry", () => {
    const bought = applied(null, purchase());
    const expired = applied(bought, periodEnded(LONG_AFTER));

    expect(outcomeOf(expired, purchase())).toBe("STALE");
  });

  it("does not throw a paid subscription back by a decline older than the renewal", () => {
    const pastDue = applied(RENEWING, declined(DECLINED_AT));
    const renewed = applied(pastDue, renewal());

    expect(outcomeOf(renewed, declined(DECLINED_AT))).toBe("STALE");
  });

  it("does not extend the grace by a second decline", () => {
    const pastDue = applied(RENEWING, declined(DECLINED_AT));

    expect(outcomeOf(pastDue, declined(IN_GRACE))).toBe("STALE");
    expect(pastDue.graceEndsAt).toEqual(GRACE_ENDS_AT);
  });
});

describe("applySubscriptionEvent special cases", () => {
  it("dates the end of a past-due subscription without a grace by the event", () => {
    expect(applied(PAST_DUE_WITHOUT_GRACE, graceEnded(AFTER_GRACE))).toStrictEqual(
      buildState({ status: SubscriptionStatus.EXPIRED, endedAt: AFTER_GRACE }),
    );
  });

  it("dates the end of a subscription cancelled in the grace by the cancel", () => {
    const cancelled = applied(PAST_DUE, cancel(IN_GRACE));

    expect(applied(cancelled, periodEnded(AFTER_GRACE)).endedAt).toEqual(IN_GRACE);
  });

  it("keeps an auto-renewing subscription alive long past its end and takes a late renewal", () => {
    expect(outcomeOf(RENEWING, periodEnded(LONG_AFTER))).toBe("NO_TRANSITION");
    expect(
      applied(
        RENEWING,
        renewal({ paidAt: LONG_AFTER, periodStart: LONG_AFTER, periodEnd: at(LONG_AFTER, 1) }),
      ).currentPeriodStart,
    ).toEqual(LONG_AFTER);
  });

  it.each([
    ["an applied event", PAST_DUE, renewal()],
    ["a refused event", PAST_DUE, declined(IN_GRACE)],
  ])("leaves the given state as it was on %s", (_name, given, event) => {
    const state = structuredClone(given);

    applySubscriptionEvent(state, event);

    expect(state).toStrictEqual(given);
  });
});
