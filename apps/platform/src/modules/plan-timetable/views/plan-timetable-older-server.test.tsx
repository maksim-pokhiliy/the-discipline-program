import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { render } from "@app/test/render";
import { buildOpenPlan, sessionTitleOf } from "@app/test/timetable-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { PlanTimetableView } = await import("./plan-timetable-view");

const PLAN_ID = "plan-strength";
const PLAN_TITLE = "Strength Cycle";
const TIMETABLE_PATH = "/api/platform/athlete/plan-timetable";

const plan = buildOpenPlan({
  planId: PLAN_ID,
  planTitle: PLAN_TITLE,
  todayWeekIndex: null,
});

const bodyWithoutAccess = JSON.stringify({ plans: [plan] }, (key, value: unknown) =>
  key === "access" ? undefined : value,
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PlanTimetableView on the answer of an older server", () => {
  it("shows the workout and no wall when the plan carries no access", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(bodyWithoutAccess, { status: 200 }));

    render(<PlanTimetableView />);

    await screen.findAllByText(PLAN_TITLE);

    expect(fetchSpy).toHaveBeenCalledWith(TIMETABLE_PATH, expect.anything());
    expect(screen.queryByRole("heading", { name: "Subscription inactive" })).toBeNull();
    expect(screen.getByText(sessionTitleOf(PLAN_ID, 0))).toBeInTheDocument();
  });
});
