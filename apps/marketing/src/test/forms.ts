import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";

type SentRequest = { path: string; body: unknown };

const sent: SentRequest[] = [];

export const SERVER_TEXT = "Synthetic server text";

const failWith = (status: number) => async (): Promise<Response> =>
  Response.json({ error: { message: SERVER_TEXT } }, { status });

export const FAILURES = [
  { failure: "a refused field", answer: failWith(400) },
  { failure: "a broken server", answer: failWith(500) },
  {
    failure: "a request that never arrives",
    answer: (): Promise<Response> => Promise.reject(new Error(SERVER_TEXT)),
  },
];

export const acceptRequest = async (): Promise<Response> =>
  Response.json({ success: true, message: SERVER_TEXT });

export const answerRequestsWith = (answer: () => Promise<Response>): void => {
  sent.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    sent.push({
      path: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });

    return answer();
  });
};

export const readSentRequests = (): SentRequest[] => [...sent];

export const fieldNamed = (label: string): HTMLElement =>
  screen.getByRole("textbox", { name: (name) => name.startsWith(label) });

export const type = (label: string, value: string): void => {
  fireEvent.change(fieldNamed(label), { target: { value } });
};

export const leave = (label: string): void => {
  fireEvent.focus(fieldNamed(label));
  fireEvent.blur(fieldNamed(label));
};

export const lineUnder = (label: string): string => {
  const ids = fieldNamed(label).getAttribute("aria-describedby")?.split(" ") ?? [];

  return ids.map((id) => document.getElementById(id)?.textContent ?? "").join(" ");
};
