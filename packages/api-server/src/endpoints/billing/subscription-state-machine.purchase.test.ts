import { describe, expect, it } from "vitest";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { InternalServerError } from "@repo/errors";

import { applySubscriptionEvent } from "./subscription-state-machine";
import {
  type SubscriptionEvent,
  type SubscriptionRefusal,
  type SubscriptionState,
  type SubscriptionTransition,
} from "./subscription-state-machine.types";

const PERIOD_START = new Date("2026-09-01T09:30:00.000Z");
const PERIOD_END = new Date("2026-09-29T09:30:00.000Z");
const MID_PERIOD = new Date("2026-09-15T12:00:00.000Z");
const GRACE_ENDS_AT = new Date("2026-10-01T11:00:00.000Z");
const PAID_END = new Date("2026-10-27T09:30:00.000Z");
const SECOND_PAID_END = new Date("2026-11-24T09:30:00.000Z");
const LONG_AFTER = new Date("2027-03-01T00:00:00.000Z");
const LONG_AFTER_END = new Date("2027-03-29T00:00:00.000Z");
const LEFTOVER = new Date("2025-01-15T00:00:00.000Z");
const INVALID_DATE = new Date(Number.NaN);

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
const CANCELED = buildState({ status: SubscriptionStatus.CANCELED, canceledAt: MID_PERIOD });
const PAST_DUE = buildState({ status: SubscriptionStatus.PAST_DUE, graceEndsAt: GRACE_ENDS_AT });
const PAST_DUE_WITHOUT_GRACE = buildState({ status: SubscriptionStatus.PAST_DUE });
const EXPIRED = buildState({
  status: SubscriptionStatus.EXPIRED,
  autoRenew: false,
  endedAt: PERIOD_END,
});

const FORMS: [formName: string, autoRenew: boolean][] = [
  ["the auto-renewing form", true],
  ["the one-period form", false],
];

const purchase = (
  periodStart: Date,
  periodEnd: Date,
  autoRenew: boolean,
  paidAt: Date = periodStart,
): SubscriptionEvent => ({
  kind: "purchase-paid",
  paidAt,
  periodStart,
  periodEnd,
  autoRenew,
});

const refused = (reason: SubscriptionRefusal): SubscriptionTransition => ({
  kind: "refused",
  reason,
});

const activeFor = (
  currentPeriodStart: Date,
  currentPeriodEnd: Date,
  autoRenew: boolean,
): SubscriptionTransition => ({
  kind: "applied",
  next: {
    status: SubscriptionStatus.ACTIVE,
    autoRenew,
    currentPeriodStart,
    currentPeriodEnd,
    graceEndsAt: null,
    canceledAt: null,
    endedAt: null,
  },
});

const withLeftovers = (state: SubscriptionState): SubscriptionState => ({
  ...state,
  graceEndsAt: state.status === SubscriptionStatus.PAST_DUE ? state.graceEndsAt : LEFTOVER,
  canceledAt: state.canceledAt ?? LEFTOVER,
  endedAt: state.endedAt ?? LEFTOVER,
});

const applied = (state: SubscriptionState | null, event: SubscriptionEvent): SubscriptionState => {
  const transition = applySubscriptionEvent(state, event);

  expect(transition, `${event.kind} has to be applied`).toMatchObject({ kind: "applied" });

  if (transition.kind !== "applied") {
    throw new Error(transition.reason);
  }

  return transition.next;
};

type ExpectedOf = (periodStart: Date, autoRenew: boolean) => SubscriptionTransition;

type TableCell = [cellName: string, state: SubscriptionState, periodStart: Date, of: ExpectedOf];

const stale: ExpectedOf = () => refused("STALE");
const unapplied: ExpectedOf = () => refused("UNAPPLIED_PAYMENT");
const extended: ExpectedOf = (_start, autoRenew) => activeFor(PERIOD_START, PAID_END, autoRenew);
const extendedRenewing: ExpectedOf = () => activeFor(PERIOD_START, PAID_END, true);
const newPeriod: ExpectedOf = (start, autoRenew) => activeFor(start, PAID_END, autoRenew);

const JUST_BEFORE = at(PERIOD_END, -1);
const JUST_AFTER = at(PERIOD_END, 1);

const CHANGED_CELLS: TableCell[] = [
  ["auto-renewing, a millisecond before its end", RENEWING, JUST_BEFORE, stale],
  ["not renewing, a millisecond before its end", ONE_OFF, JUST_BEFORE, stale],
  ["cancelled, a millisecond before its end", CANCELED, JUST_BEFORE, stale],
  ["in the grace, a millisecond before its period's end", PAST_DUE, JUST_BEFORE, stale],
  [
    "past due without a grace, a millisecond before its period's end",
    PAST_DUE_WITHOUT_GRACE,
    JUST_BEFORE,
    stale,
  ],
  ["expired, a millisecond before its period's end", EXPIRED, JUST_BEFORE, stale],
  ["auto-renewing, at its end", RENEWING, PERIOD_END, extendedRenewing],
  ["not renewing, at its end", ONE_OFF, PERIOD_END, extended],
  ["cancelled, at its end", CANCELED, PERIOD_END, extended],
  ["in the grace, at its period's end", PAST_DUE, PERIOD_END, newPeriod],
];

const KEPT_CELLS: TableCell[] = [
  ["auto-renewing, a millisecond after its end", RENEWING, JUST_AFTER, unapplied],
  ["auto-renewing, long after its end", RENEWING, at(PAID_END, -1), unapplied],
  ["not renewing, a millisecond after its end", ONE_OFF, JUST_AFTER, unapplied],
  ["cancelled, a millisecond after its end", CANCELED, JUST_AFTER, newPeriod],
  ["in the grace, a millisecond after its period's end", PAST_DUE, JUST_AFTER, unapplied],
  ["past due without a grace, at its period's end", PAST_DUE_WITHOUT_GRACE, PERIOD_END, unapplied],
  [
    "past due without a grace, a millisecond after its period's end",
    PAST_DUE_WITHOUT_GRACE,
    JUST_AFTER,
    unapplied,
  ],
  ["expired, at its period's end", EXPIRED, PERIOD_END, newPeriod],
  ["expired, a millisecond after its period's end", EXPIRED, JUST_AFTER, newPeriod],
];

const inBothForms = (
  cells: TableCell[],
): [name: string, state: SubscriptionState, event: SubscriptionEvent, SubscriptionTransition][] =>
  cells.flatMap(([cellName, state, periodStart, expectedOf]) =>
    FORMS.map(
      ([formName, autoRenew]): [
        string,
        SubscriptionState,
        SubscriptionEvent,
        SubscriptionTransition,
      ] => [
        `${cellName}, ${formName}`,
        state,
        purchase(periodStart, PAID_END, autoRenew),
        expectedOf(periodStart, autoRenew),
      ],
    ),
  );

const expectCell = (
  state: SubscriptionState,
  event: SubscriptionEvent,
  expected: SubscriptionTransition,
): void => {
  expect(applySubscriptionEvent(state, event)).toStrictEqual(expected);
  expect(applySubscriptionEvent(withLeftovers(state), event)).toStrictEqual(expected);
};

const LIVE_ROWS: [name: string, state: SubscriptionState][] = [
  ["a subscription that does not renew", ONE_OFF],
  ["a cancelled subscription", CANCELED],
  ["a subscription in its grace", PAST_DUE],
];

describe("a paid purchase over a row, by the start of its period", () => {
  it.each(inBothForms(CHANGED_CELLS))("%s", (_name, state, event, expected) => {
    expectCell(state, event, expected);
  });
});

describe("a paid purchase over a row, what the table keeps", () => {
  it.each(inBothForms(KEPT_CELLS))("%s", (_name, state, event, expected) => {
    expectCell(state, event, expected);
  });

  it.each(FORMS)("opens a first subscription in %s", (_formName, autoRenew) => {
    expect(applySubscriptionEvent(null, purchase(PERIOD_END, PAID_END, autoRenew))).toStrictEqual(
      activeFor(PERIOD_END, PAID_END, autoRenew),
    );
  });
});

describe("a paid purchase given again", () => {
  it.each(LIVE_ROWS)("is stale right after it was applied to %s", (_name, state) => {
    const event = purchase(PERIOD_END, PAID_END, false);

    expect(applySubscriptionEvent(applied(state, event), event)).toStrictEqual(refused("STALE"));
  });

  it.each(LIVE_ROWS)("does not revive %s cancelled since", (_name, state) => {
    const event = purchase(PERIOD_END, PAID_END, true);
    const cancelled = applied(applied(state, event), {
      kind: "cancel-requested",
      canceledAt: at(PERIOD_END, 1),
    });

    expect(applySubscriptionEvent(cancelled, event)).toStrictEqual(refused("STALE"));
  });

  it.each(LIVE_ROWS)("does not revive %s whose paid period is over since", (_name, state) => {
    const event = purchase(PERIOD_END, PAID_END, false);
    const ended = applied(applied(state, event), { kind: "period-ended", now: PAID_END });

    expect(applySubscriptionEvent(ended, event)).toStrictEqual(refused("STALE"));
  });

  it.each(LIVE_ROWS)("is stale for %s after a second extension", (_name, state) => {
    const first = purchase(PERIOD_END, PAID_END, false);
    const second = purchase(PAID_END, SECOND_PAID_END, false);
    const extendedTwice = applied(applied(state, first), second);

    expect(applySubscriptionEvent(extendedTwice, first)).toStrictEqual(refused("STALE"));
    expect(applySubscriptionEvent(extendedTwice, second)).toStrictEqual(refused("STALE"));
  });

  it("is stale after it opened a new period over a cancelled and an expired subscription", () => {
    const event = purchase(JUST_AFTER, PAID_END, false);

    expect(applySubscriptionEvent(applied(CANCELED, event), event)).toStrictEqual(refused("STALE"));
    expect(applySubscriptionEvent(applied(EXPIRED, event), event)).toStrictEqual(refused("STALE"));
  });
});

describe("two different extensions in a row", () => {
  it("move the end twice and the start not at all", () => {
    const once = applied(ONE_OFF, purchase(PERIOD_END, PAID_END, false));

    expect(applySubscriptionEvent(once, purchase(PAID_END, SECOND_PAID_END, true))).toStrictEqual(
      activeFor(PERIOD_START, SECOND_PAID_END, true),
    );
  });
});

describe("a paid purchase and the state it is given", () => {
  it.each(LIVE_ROWS)("extends or settles %s without touching it", (_name, given) => {
    const state = structuredClone(given);

    applied(state, purchase(PERIOD_END, PAID_END, true));

    expect(state).toStrictEqual(given);
  });
});

type BrokenEvent = [name: string, event: SubscriptionEvent];

const BROKEN_EVENTS: BrokenEvent[] = [
  ["a purchase without a start", purchase(INVALID_DATE, PAID_END, false, PERIOD_END)],
  ["a purchase without an end", purchase(PERIOD_END, INVALID_DATE, false)],
  ["a purchase that ends at its start", purchase(LONG_AFTER, LONG_AFTER, false)],
  ["a purchase that ends before its start", purchase(LONG_AFTER, at(LONG_AFTER, -1), false)],
  [
    "a renewal without a payment date",
    {
      kind: "renewal-paid",
      paidAt: INVALID_DATE,
      periodStart: LONG_AFTER,
      periodEnd: LONG_AFTER_END,
    },
  ],
  [
    "a renewal without a start",
    {
      kind: "renewal-paid",
      paidAt: LONG_AFTER,
      periodStart: INVALID_DATE,
      periodEnd: LONG_AFTER_END,
    },
  ],
  [
    "a renewal without an end",
    {
      kind: "renewal-paid",
      paidAt: LONG_AFTER,
      periodStart: LONG_AFTER,
      periodEnd: INVALID_DATE,
    },
  ],
  [
    "a renewal that ends at its start",
    {
      kind: "renewal-paid",
      paidAt: LONG_AFTER,
      periodStart: LONG_AFTER,
      periodEnd: LONG_AFTER,
    },
  ],
  [
    "a renewal that ends before its start",
    {
      kind: "renewal-paid",
      paidAt: LONG_AFTER,
      periodStart: LONG_AFTER,
      periodEnd: at(LONG_AFTER, -1),
    },
  ],
  ["a decline without a date", { kind: "renewal-declined", declinedAt: INVALID_DATE }],
  ["an end of the grace without a date", { kind: "grace-ended", now: INVALID_DATE }],
  ["a cancel without a date", { kind: "cancel-requested", canceledAt: INVALID_DATE }],
  ["an end of the period without a date", { kind: "period-ended", now: INVALID_DATE }],
];

const ROWS_FOR_BROKEN_EVENTS: [name: string, state: SubscriptionState | null][] = [
  ["with no row", null],
  ["over an auto-renewing subscription", RENEWING],
  ["over an expired subscription", EXPIRED],
];

const BROKEN_CASES = BROKEN_EVENTS.flatMap(([eventName, event]) =>
  ROWS_FOR_BROKEN_EVENTS.map(
    ([rowName, state]): [string, SubscriptionState | null, SubscriptionEvent] => [
      `${eventName}, ${rowName}`,
      state,
      event,
    ],
  ),
);

describe("an event with a broken date", () => {
  it.each(BROKEN_CASES)("throws on %s", (_name, state, event) => {
    expect(() => applySubscriptionEvent(state, event)).toThrow(InternalServerError);
  });
});
