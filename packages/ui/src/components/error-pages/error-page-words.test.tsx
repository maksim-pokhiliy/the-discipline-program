import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { render } from "../../test/render";

import { ErrorPageContent } from "./error-page-content";
import { NotFoundPageContent } from "./not-found-page-content";

const DIGEST = "digest-4711";
const failure = (digest?: string): Error & { digest?: string } =>
  Object.assign(new Error("Server detail"), digest === undefined ? {} : { digest });

describe("ErrorPageContent", () => {
  it("keeps today's English, home address and no language when it is given no words", () => {
    const { container } = render(<ErrorPageContent error={failure(DIGEST)} reset={vi.fn()} />);

    expect(screen.getByText("Error")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText(`Error ID: ${DIGEST}`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
    expect(container.querySelector("[lang]")).toBeNull();
  });

  it("shows the words, the home address and the language it is given, and none of its own", () => {
    const reset = vi.fn();
    const { container } = render(
      <ErrorPageContent
        error={failure(DIGEST)}
        reset={reset}
        glyph="Помилка"
        title="Щось пішло не так"
        errorIdLabel="Код помилки:"
        retryLabel="Спробувати ще раз"
        homeLabel="На головну"
        homeHref="/uk"
        lang="uk"
      />,
    );

    expect(screen.getByText("Помилка")).toBeInTheDocument();
    expect(screen.getByText("Щось пішло не так")).toBeInTheDocument();
    expect(screen.getByText(`Код помилки: ${DIGEST}`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "На головну" })).toHaveAttribute("href", "/uk");
    expect(container.textContent).not.toMatch(/Error|went wrong|Try again|Go home/);
    expect(container.firstElementChild).toHaveAttribute("lang", "uk");

    fireEvent.click(screen.getByRole("button", { name: "Спробувати ще раз" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("shows no identifier line for an error without one", () => {
    const { container } = render(<ErrorPageContent error={failure()} reset={vi.fn()} />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(container).not.toHaveTextContent("Error ID:");
  });
});

describe("NotFoundPageContent", () => {
  it("keeps today's English, home address and no language when it is given no words", () => {
    const { container } = render(<NotFoundPageContent />);

    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByText("Page not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
    expect(container.querySelector("[lang]")).toBeNull();
  });

  it("shows the words, the home address and the language it is given beside the 404", () => {
    const { container } = render(
      <NotFoundPageContent
        title="Сторінку не знайдено"
        homeLabel="На головну"
        homeHref="/uk"
        lang="uk"
      />,
    );

    expect(screen.getByText("Сторінку не знайдено")).toBeInTheDocument();
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "На головну" })).toHaveAttribute("href", "/uk");
    expect(container.textContent).not.toMatch(/Page not found|Go home/);
    expect(container.firstElementChild).toHaveAttribute("lang", "uk");
  });
});
