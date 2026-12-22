import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { render } from "@app/test/render";

import { SubscriptionWall } from "./subscription-wall";

describe("SubscriptionWall", () => {
  it("says that the subscription is inactive and what is still available", () => {
    render(<SubscriptionWall />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Subscription inactive" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Access to this program is paused. Your profile and records are still available.",
      ),
    ).toBeInTheDocument();
  });

  it("offers no button and no link", () => {
    render(<SubscriptionWall />);

    expect(screen.getByText("Subscription inactive")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
