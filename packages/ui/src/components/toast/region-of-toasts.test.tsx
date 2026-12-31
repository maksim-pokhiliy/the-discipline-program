import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { render } from "../../test/render";

import { Toaster } from "./index";

describe("the region of the toasts", () => {
  it("is named in English when nobody names it", () => {
    render(<Toaster />);

    expect(screen.getByRole("region", { name: "Notifications alt+T" })).toBeInTheDocument();
  });

  it("is named by the label it is given", () => {
    const { rerender } = render(<Toaster regionLabel="Сповіщення" />);

    expect(screen.getByRole("region").getAttribute("aria-label")).toBe("Сповіщення alt+T");

    rerender(<Toaster regionLabel="Powiadomienia" />);

    expect(screen.getByRole("region").getAttribute("aria-label")).toBe("Powiadomienia alt+T");
  });
});
