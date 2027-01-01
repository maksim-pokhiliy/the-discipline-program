import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { render } from "../../test/render";

import { ContentSection } from "./content-section";

describe("ContentSection language", () => {
  it("carries the language it is given on its section element", () => {
    render(<ContentSection id="journey" title="Journey" lang="en" animated={false} />);

    expect(screen.getByRole("region", { name: "Journey" })).toHaveAttribute("lang", "en");
  });

  it("carries no language when it is given none", () => {
    const { container } = render(<ContentSection id="journey" title="Journey" animated={false} />);

    expect(screen.getByRole("region", { name: "Journey" })).toBeInTheDocument();
    expect(container.querySelector("[lang]")).toBeNull();
  });
});
