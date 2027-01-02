import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { render } from "@app/test/render";

import { SignInFrame, type SignInFrameProps } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);

const PAGE_WITHOUT_TEXT: SignInFrameProps = {
  language: { code: "uk", tag: "uk-UA" },
  words: {
    title: "The Discipline Program",
    description: "Тренувальна платформа для тренерів і атлетів",
    notifications: "Сповіщення",
    changeLanguage: "Змінити мову",
  },
  languages: [{ code: "en", name: "English", href: "?lang=en" }],
  title: "Посилання вже не діє",
  line: "Можливо, строк посилання минув.",
  children: <button type="button">Отримати нове посилання</button>,
};

const UKRAINIAN_PAGE: SignInFrameProps = {
  ...PAGE_WITHOUT_TEXT,
  text: "Попроси нове посилання.",
};

const ENGLISH_PAGE: SignInFrameProps = {
  language: { code: "en", tag: "en-GB" },
  words: {
    title: "The Discipline Program",
    description: "Coach & Athlete training platform",
    notifications: "Notifications",
    changeLanguage: "Change language",
  },
  languages: [{ code: "uk", name: "Українська", href: "?lang=uk" }],
  title: "Reset link no longer valid",
  line: "This link may have expired.",
  children: <button type="button">Request a new link</button>,
};

const isBefore = (first: Element, second: Element): boolean =>
  (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

const partsWith = (text: string): HTMLElement[] => [
  screen.getByRole("img", { name: "The Discipline Program" }),
  screen.getByRole("heading", { level: 1, name: "Посилання вже не діє" }),
  screen.getByText("Можливо, строк посилання минув."),
  screen.getByRole("separator"),
  screen.getByText(text),
  screen.getByRole("button", { name: "Отримати нове посилання" }),
  screen.getByRole("navigation", { name: "Змінити мову" }),
];

const expectInOrder = (...parts: HTMLElement[]): void => {
  parts.reduce((before, part) => {
    expect(isBefore(before, part)).toBe(true);

    return part;
  });
};

beforeEach(() => {
  document.documentElement.lang = "en";
});

describe("the frame of a page without a sign-in", () => {
  it("draws the logo, the heading, the line, the texts, the content and the switch", () => {
    const { container } = render(<SignInFrame {...UKRAINIAN_PAGE} />);

    expectInOrder(...partsWith("Попроси нове посилання."));
    expect(container.firstElementChild).toHaveAttribute("lang", "uk");
  });

  it("draws a small line in the place of the text", () => {
    render(<SignInFrame {...PAGE_WITHOUT_TEXT} smallLine="Посилання діє ще 5 годин." />);

    expectInOrder(...partsWith("Посилання діє ще 5 годин."));
  });

  it("announces its texts politely when it is told that they change", () => {
    const { rerender } = render(<SignInFrame {...UKRAINIAN_PAGE} isLive />);
    const announced = screen.getByRole("heading", { level: 1 }).closest("[aria-live]");

    expect(announced).toHaveAttribute("aria-live", "polite");
    expect(announced).toContainElement(screen.getByText("Можливо, строк посилання минув."));
    expect(announced).toContainElement(screen.getByText("Попроси нове посилання."));

    rerender(<SignInFrame {...UKRAINIAN_PAGE} />);

    expect(screen.getByRole("heading", { level: 1 }).closest("[aria-live]")).toBeNull();
  });
});

describe("the language of the document", () => {
  it("is that of the page while the page is shown, and English after it", () => {
    const { unmount } = render(<SignInFrame {...UKRAINIAN_PAGE} />);

    expect(document.documentElement.lang).toBe("uk");

    unmount();

    expect(document.documentElement.lang).toBe("en");
  });

  it("is that of the page that was opened last", () => {
    const { rerender } = render(<SignInFrame key="first" {...ENGLISH_PAGE} />);

    rerender(<SignInFrame key="second" {...UKRAINIAN_PAGE} />);

    expect(document.documentElement.lang).toBe("uk");

    rerender(<SignInFrame key="third" {...UKRAINIAN_PAGE} />);

    expect(document.documentElement.lang).toBe("uk");

    rerender(<SignInFrame key="fourth" {...ENGLISH_PAGE} />);

    expect(document.documentElement.lang).toBe("en");
  });
});
