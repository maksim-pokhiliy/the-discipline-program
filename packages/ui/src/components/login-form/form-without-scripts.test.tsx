import { describe, expect, it, vi } from "vitest";

import { render } from "../../test/render";

import { LoginForm } from "./index";

describe("the form of a sign-in that is sent before the scripts have loaded", () => {
  it("puts nothing into the address", () => {
    const { container } = render(<LoginForm onSubmit={vi.fn()} />);

    expect(container.querySelector("form")).toHaveAttribute("method", "post");
  });
});
