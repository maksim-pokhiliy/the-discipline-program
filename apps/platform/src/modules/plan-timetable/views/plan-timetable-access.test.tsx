import { fireEvent, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { type PlanTimetableView as PlanView } from "@repo/contracts/lms/plan-timetable";

import type * as Hooks from "@app/lib/hooks";
import { isDisplayedAtWidth } from "@app/test/displayed-at-width";
import { render } from "@app/test/render";
import { buildClosedPlan, buildOpenPlan, sessionTitleOf } from "@app/test/timetable-fixtures";

const usePlanTimetableMock = vi.fn();
const scrollIntoViewMock = vi.fn<(this: Element) => void>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@app/lib/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof Hooks>();

  return { ...actual, usePlanTimetable: () => usePlanTimetableMock() };
});

const { PlanTimetableView } = await import("./plan-timetable-view");

const PHONE_PX = 390;
const DESKTOP_PX = 1280;
const WEEKS_PAST_DOTS = 17;

const OPEN_ID = "plan-open";
const OPEN_TITLE = "Strength Cycle";
const CLOSED_TITLE = "Engine Block";
const CLOSED_PILL = `${CLOSED_TITLE} · Inactive`;
const WALL_TITLE = "Subscription inactive";

const closed = buildClosedPlan("plan-closed", CLOSED_TITLE);
const open = buildOpenPlan({ planId: OPEN_ID, planTitle: OPEN_TITLE });
const longOpen = buildOpenPlan({
  planId: OPEN_ID,
  planTitle: OPEN_TITLE,
  weekCount: WEEKS_PAST_DOTS,
  todayWeekIndex: 0,
  landingWeekIndex: 3,
});

const servePlans = (plans: PlanView[]): void => {
  usePlanTimetableMock.mockReturnValue({ data: { plans }, isLoading: false, error: null });
};

const renderPlans = (...plans: PlanView[]): { refetch: (...next: PlanView[]) => void } => {
  servePlans(plans);

  const { rerender } = render(<PlanTimetableView />);

  return {
    refetch: (...next) => {
      servePlans(next);
      rerender(<PlanTimetableView />);
    },
  };
};

const pillOf = (name: string): HTMLElement => screen.getByRole("button", { name });

const railCardOf = (title: string): HTMLElement => {
  const [card, ...others] = screen.getAllByRole("button").filter((button) => {
    const text = button.textContent ?? "";

    return text.includes(title) && text !== title && text !== `${title} · Inactive`;
  });

  if (card === undefined || others.length > 0) {
    throw new Error(`expected one rail card of ${title}, got ${card ? others.length + 1 : 0}`);
  }

  return card;
};

const progressBarsIn = (card: HTMLElement): Element[] =>
  Array.from(card.querySelectorAll("*")).filter(
    (element) => element.textContent === "" && getComputedStyle(element).width.endsWith("%"),
  );

const outsideButtons = (elements: HTMLElement[]): HTMLElement[] =>
  elements.filter((element) => element.closest("button") === null);

const headingTextsAt = (title: string, width: number): HTMLElement[] =>
  outsideButtons(screen.queryAllByText(title)).filter((element) =>
    isDisplayedAtWidth(element, width),
  );

const countWeekControls = () => ({
  previousWeek: screen.queryAllByRole("button", { name: "Previous week" }).length,
  nextWeek: screen.queryAllByRole("button", { name: "Next week" }).length,
  weekCount: outsideButtons(screen.queryAllByText(/^Week \d+ of \d+$/)).length,
  progress: screen.queryAllByText(/^\d+ of \d+ done$/).length,
  sessions: screen.queryAllByText(/^Workout \d+ of /).length,
  jumpToToday: screen.queryAllByRole("button", { name: /jump to today/i }).length,
  planWeeks: screen.queryAllByText("Plan Weeks").length,
});

const follows = (earlier: Element, later: Element): boolean =>
  (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeAll(() => {
  Element.prototype.scrollIntoView = scrollIntoViewMock;
});

afterAll(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PlanTimetableView with a closed plan", () => {
  it("opens on the open plan when the closed one is first", () => {
    renderPlans(closed, open);

    expect(pillOf(CLOSED_PILL)).toBeInTheDocument();
    expect(screen.getByText(sessionTitleOf(OPEN_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it.each([
    ["the rail", () => railCardOf(CLOSED_TITLE)],
    ["the switcher", () => pillOf(CLOSED_PILL)],
  ])("replaces the program with the wall when it is picked from %s", (_name, control) => {
    renderPlans(longOpen, closed);

    expect(countWeekControls()).toEqual({
      previousWeek: 1,
      nextWeek: 1,
      weekCount: 1,
      progress: 1,
      sessions: 1,
      jumpToToday: 1,
      planWeeks: 1,
    });

    fireEvent.click(control());

    expect(screen.getByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(countWeekControls()).toEqual({
      previousWeek: 0,
      nextWeek: 0,
      weekCount: 0,
      progress: 0,
      sessions: 0,
      jumpToToday: 0,
      planWeeks: 0,
    });
  });

  it.each([
    ["the rail", DESKTOP_PX, () => railCardOf(OPEN_TITLE)],
    ["the switcher", PHONE_PX, () => pillOf(OPEN_TITLE)],
  ])("returns to the viewed week of the open plan from %s", (_name, width, control) => {
    renderPlans(buildOpenPlan({ planId: OPEN_ID, planTitle: OPEN_TITLE, weekCount: 3 }), closed);

    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    fireEvent.click(pillOf(CLOSED_PILL));

    expect(screen.getByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(screen.queryByText(sessionTitleOf(OPEN_ID, 1))).toBeNull();
    expect(isDisplayedAtWidth(control(), width)).toBe(true);

    fireEvent.click(control());

    expect(screen.getByText(sessionTitleOf(OPEN_ID, 1))).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it("names a lone closed plan at every width, over the wall", () => {
    renderPlans(closed);

    expect(screen.getByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(headingTextsAt(CLOSED_TITLE, PHONE_PX)).toHaveLength(1);
    expect(headingTextsAt(CLOSED_TITLE, DESKTOP_PX)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: CLOSED_PILL })).toBeNull();
    expect(screen.queryByText("No active plans")).toBeNull();
  });

  it("marks the rail card inactive in place of its progress", () => {
    renderPlans(open, closed);

    const openCard = railCardOf(OPEN_TITLE);
    const closedCard = railCardOf(CLOSED_TITLE);

    expect(openCard).toHaveTextContent("Week 1 of 1");
    expect(openCard).toHaveTextContent("0 / 1 done");
    expect(progressBarsIn(openCard)).toHaveLength(1);

    expect(within(closedCard).getByText(CLOSED_TITLE)).toBeInTheDocument();
    expect(within(closedCard).getByText("Inactive")).toBeInTheDocument();
    expect(closedCard.querySelector("svg")).not.toBeNull();
    expect(closedCard).not.toHaveTextContent(/week/i);
    expect(closedCard).not.toHaveTextContent(/done/i);
    expect(progressBarsIn(closedCard)).toHaveLength(0);
  });

  it("marks the switcher pill of the closed plan alone", () => {
    renderPlans(open, closed);

    expect(pillOf(CLOSED_PILL).querySelector("svg")).not.toBeNull();
    expect(pillOf(OPEN_TITLE).querySelector("svg")).toBeNull();
  });

  it("counts one open plan beside a closed one", () => {
    renderPlans(open, closed);

    expect(railCardOf(CLOSED_TITLE)).toBeInTheDocument();
    expect(screen.getByText("1 active")).toBeInTheDocument();
  });

  it("counts no plan when none is open", () => {
    renderPlans(closed, buildClosedPlan("plan-closed-too", "Gymnastics Block"));

    expect(screen.getByText("0 active")).toBeInTheDocument();
  });
});

describe("PlanTimetableView after a refetch", () => {
  const OTHER_ID = "plan-other";
  const OTHER_TITLE = "Gymnastics Block";
  const THIRD_ID = "plan-third";
  const THIRD_TITLE = "Barbell Club";

  const other = buildOpenPlan({ planId: OTHER_ID, planTitle: OTHER_TITLE });
  const otherClosed = buildClosedPlan(OTHER_ID, OTHER_TITLE);
  const openClosed = buildClosedPlan(OPEN_ID, OPEN_TITLE);
  const third = buildOpenPlan({ planId: THIRD_ID, planTitle: THIRD_TITLE });

  it("puts the wall in place of the plan it opened on when that plan closes", () => {
    const { refetch } = renderPlans(open, other);

    expect(screen.getByText(sessionTitleOf(OPEN_ID, 0))).toBeInTheDocument();

    refetch(openClosed, other);

    expect(screen.getByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(headingTextsAt(OPEN_TITLE, PHONE_PX)).toHaveLength(1);
    expect(headingTextsAt(OPEN_TITLE, DESKTOP_PX)).toHaveLength(1);
    expect(pillOf(`${OPEN_TITLE} · Inactive`)).toBeInTheDocument();
    expect(within(railCardOf(OPEN_TITLE)).getByText("Inactive")).toBeInTheDocument();
    expect(screen.queryByText(sessionTitleOf(OTHER_ID, 0))).toBeNull();
  });

  it.each([
    ["an earlier plan opens", [otherClosed, open]],
    ["an earlier plan is added", [open]],
  ])("stays on the plan it opened on when %s", (_name, before) => {
    const { refetch } = renderPlans(...before);

    expect(screen.getByText(sessionTitleOf(OPEN_ID, 0))).toBeInTheDocument();

    refetch(other, open);

    expect(pillOf(OTHER_TITLE)).toBeInTheDocument();
    expect(screen.getByText(sessionTitleOf(OPEN_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(sessionTitleOf(OTHER_ID, 0))).toBeNull();
  });

  it("goes to the open plan when it opened with none open", () => {
    const { refetch } = renderPlans(closed, otherClosed);

    expect(screen.queryByText(sessionTitleOf(OTHER_ID, 0))).toBeNull();

    refetch(closed, other);

    expect(screen.getByText(sessionTitleOf(OTHER_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it("falls back to the default when the plan it opened on leaves the list", () => {
    const { refetch } = renderPlans(open, other);

    expect(screen.getByText(sessionTitleOf(OPEN_ID, 0))).toBeInTheDocument();

    refetch(closed, other);

    expect(screen.getByText(sessionTitleOf(OTHER_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it("falls back to the default when the picked plan leaves the list", () => {
    const { refetch } = renderPlans(open, other, third);

    fireEvent.click(pillOf(OTHER_TITLE));

    expect(screen.getByText(sessionTitleOf(OTHER_ID, 0))).toBeInTheDocument();

    refetch(openClosed, third);

    expect(screen.getByText(sessionTitleOf(THIRD_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(WALL_TITLE)).toBeNull();
  });

  it.each([
    ["it moved to once that plan opened", [closed, otherClosed], [closed, other]],
    ["it fell back to when its own plan left the list", [open, other], [closed, other]],
  ])("stays on the plan %s", (_name, before, after) => {
    const { refetch } = renderPlans(...before);

    refetch(...after);

    expect(screen.getByText(sessionTitleOf(OTHER_ID, 0))).toBeInTheDocument();

    refetch(third, other);

    expect(pillOf(THIRD_TITLE)).toBeInTheDocument();
    expect(screen.getByText(sessionTitleOf(OTHER_ID, 0))).toBeInTheDocument();
    expect(screen.queryByText(sessionTitleOf(THIRD_ID, 0))).toBeNull();

    refetch(third, otherClosed);

    expect(screen.getByRole("heading", { name: WALL_TITLE })).toBeInTheDocument();
    expect(headingTextsAt(OTHER_TITLE, PHONE_PX)).toHaveLength(1);
    expect(screen.queryByText(sessionTitleOf(THIRD_ID, 0))).toBeNull();
  });
});

describe("PlanTimetableView with open plans only", () => {
  const other = buildOpenPlan({ planId: "plan-open-too", planTitle: "Gymnastics Block" });

  it("keeps the switcher between the week navigation and the progress", () => {
    renderPlans(open, other);

    const pill = pillOf(OPEN_TITLE);

    expect(follows(screen.getByRole("button", { name: "Next week" }), pill)).toBe(true);
    expect(follows(pill, screen.getByText("0 of 1 done"))).toBe(true);
    expect(isDisplayedAtWidth(pill, PHONE_PX)).toBe(true);
    expect(isDisplayedAtWidth(pill, DESKTOP_PX)).toBe(false);
    expect(screen.getByText("2 active")).toBeInTheDocument();
  });

  it("prints the plan title over the weeks on a wide screen only", () => {
    renderPlans(open);

    expect(headingTextsAt(OPEN_TITLE, PHONE_PX)).toHaveLength(0);
    expect(headingTextsAt(OPEN_TITLE, DESKTOP_PX)).toHaveLength(1);
  });

  it("scrolls to the row of today", () => {
    renderPlans(open);

    const [row] = scrollIntoViewMock.mock.contexts;

    expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: "start" });
    expect(row).toContainElement(screen.getByText(sessionTitleOf(OPEN_ID, 0)));
  });
});
