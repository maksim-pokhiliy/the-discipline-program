import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { render } from "@app/test/render";
import { buildClosedPlan, buildOpenPlan } from "@app/test/timetable-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { PlanTimetableBoard } = await import("./plan-timetable-board");

const OPEN_PILL = "Strength Cycle";
const CLOSED_PILL = "Engine Block · Inactive";
const OTHER_OPEN_PILL = "Gymnastics Block";
const WALL_TITLE = "Subscription inactive";
const SCROLLED_PX = 120;

const plans = [
  buildOpenPlan({ planId: "plan-open", planTitle: "Strength Cycle", todayWeekIndex: null }),
  buildClosedPlan("plan-closed", "Engine Block"),
  buildOpenPlan({ planId: "plan-open-too", planTitle: "Gymnastics Block", todayWeekIndex: null }),
];

const buttonOf = (name: string | RegExp): HTMLElement => screen.getByRole("button", { name });

const pillRowOf = (name: string): HTMLElement => {
  const row = buttonOf(name).parentElement;

  if (row === null) {
    throw new Error(`expected the pill ${name} to stand in a row`);
  }

  return row;
};

const isWallShown = (): boolean => screen.queryByRole("heading", { name: WALL_TITLE }) !== null;

describe("PlanTimetableBoard plan switcher", () => {
  it.each([
    { direction: "an open plan to a closed one", from: OPEN_PILL, to: CLOSED_PILL, walled: true },
    { direction: "a closed plan to an open one", from: CLOSED_PILL, to: OPEN_PILL, walled: false },
  ])("keeps its row, scroll and focus from $direction", ({ from, to, walled }) => {
    render(<PlanTimetableBoard plans={plans} />);
    fireEvent.click(buttonOf(from));

    expect(isWallShown()).toBe(!walled);

    const row = pillRowOf(to);
    const pill = buttonOf(to);

    row.scrollLeft = SCROLLED_PX;
    act(() => pill.focus());
    fireEvent.click(pill);

    expect(isWallShown()).toBe(walled);
    expect({
      isSameRow: pillRowOf(to) === row,
      scrollLeft: pillRowOf(to).scrollLeft,
      isPillFocused: document.activeElement === buttonOf(to),
    }).toEqual({ isSameRow: true, scrollLeft: SCROLLED_PX, isPillFocused: true });
  });
});

describe("PlanTimetableBoard selected plan", () => {
  it.each([
    {
      place: "the rail",
      open: /^Strength Cycle\s*Week/,
      closed: /^Engine Block\s*Inactive$/,
      otherOpen: /^Gymnastics Block\s*Week/,
    },
    {
      place: "the switcher",
      open: OPEN_PILL,
      closed: CLOSED_PILL,
      otherOpen: OTHER_OPEN_PILL,
    },
  ])("is the only one pressed in $place, and moves on a selection", (controls) => {
    const { open, closed, otherOpen } = controls;
    const pressedOnes = (): (string | RegExp)[] =>
      [open, closed, otherOpen].filter(
        (name) => screen.queryByRole("button", { name, pressed: true }) !== null,
      );

    render(<PlanTimetableBoard plans={plans} />);

    expect(pressedOnes()).toEqual([open]);

    fireEvent.click(buttonOf(closed));

    expect(pressedOnes()).toEqual([closed]);

    fireEvent.click(buttonOf(otherOpen));

    expect(pressedOnes()).toEqual([otherOpen]);
  });
});
