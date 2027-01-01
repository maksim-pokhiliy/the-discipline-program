import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { render } from "../../test/render";

import { BaseModal } from "./base-modal";

describe("BaseModal words and language", () => {
  it("names its X by the label it is given, and the X still closes it", () => {
    const onClose = vi.fn();

    render(
      <BaseModal open onClose={onClose} title="Програма" closeLabel="Закрити">
        Вміст
      </BaseModal>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Закрити" }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  });

  it("carries the language it is given on the dialog itself", () => {
    render(
      <BaseModal open onClose={vi.fn()} title="Програма" lang="uk">
        Вміст
      </BaseModal>,
    );

    expect(screen.getByRole("dialog")).toHaveAttribute("lang", "uk");
  });

  it("names its X Close and carries no language when it is given neither", () => {
    render(
      <BaseModal open onClose={vi.fn()} title="Program">
        Body
      </BaseModal>,
    );

    const dialog = screen.getByRole("dialog");

    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(dialog.closest("[lang]")).toBeNull();
    expect(dialog.querySelector("[lang]")).toBeNull();
  });

  it("takes a title with its own language in it", () => {
    render(
      <BaseModal open onClose={vi.fn()} title={<span lang="en">Strength</span>}>
        Вміст
      </BaseModal>,
    );

    expect(screen.getByText("Strength")).toHaveAttribute("lang", "en");
  });
});
