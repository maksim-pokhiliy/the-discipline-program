import { act, fireEvent } from "@testing-library/react";

const TIMER_MARGIN_MS = 20;

export const languageOf = (element: Element): string | null =>
  element.closest("[lang]")?.getAttribute("lang") ?? null;

export const languagesIn = (root: ParentNode): (string | null)[] =>
  [...root.querySelectorAll("[lang]")].map((element) => element.getAttribute("lang"));

export const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, TIMER_MARGIN_MS));
  });

export const press = (target: Element, key: string): void => {
  fireEvent.keyDown(target, { key });
  fireEvent.keyUp(target, { key });
};

export const clickLikeAPointer = (target: Element): void => {
  fireEvent.pointerDown(target);
  fireEvent.mouseDown(target);
  fireEvent.pointerUp(target);
  fireEvent.mouseUp(target);
  fireEvent.click(target);
};

export const stayOnThePage = (): (() => void) => {
  const cancel = (event: Event): void => event.preventDefault();

  document.addEventListener("click", cancel);

  return () => document.removeEventListener("click", cancel);
};
