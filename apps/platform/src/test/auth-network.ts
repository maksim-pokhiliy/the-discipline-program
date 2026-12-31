import { vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

type Answer = () => Promise<Response>;

type AskedRequest = { method: string; path: string; body: unknown };

export const PROVIDERS = "/api/auth/providers";
export const CSRF = "/api/auth/csrf";
export const SIGN_IN = "/api/auth/callback/credentials";
export const SESSION = "/api/auth/session";

const NOT_FOUND = 404;
const REFUSED = 401;

export const answerOf =
  (status: number, body: unknown): Answer =>
  async () =>
    Response.json(body, { status });

export const noNetwork: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

export const noAnswer: Answer = () => new Promise<Response>(() => undefined);

export const sessionOf = (role: UserRole): Answer =>
  answerOf(200, {
    user: { id: "user-of-a-page", role },
    expires: "2099-01-01T00:00:00.000Z",
  });

export const wrongCredentials: Answer = answerOf(REFUSED, {
  url: `${window.location.origin}/api/auth/error?error=CredentialsSignin`,
});

const SIGNED_IN: Record<string, Answer> = {
  [PROVIDERS]: answerOf(200, { credentials: { id: "credentials", type: "credentials" } }),
  [CSRF]: answerOf(200, { csrfToken: "csrf-of-a-page" }),
  [SIGN_IN]: answerOf(200, { url: `${window.location.origin}/` }),
  [SESSION]: sessionOf(UserRole.ATHLETE),
};

const requestOf = (input: RequestInfo | URL, init?: RequestInit): Request =>
  new Request(
    input instanceof Request ? input : new URL(String(input), window.location.origin),
    init,
  );

const bodyOf = async (request: Request): Promise<unknown> => {
  const text = await request.text();

  try {
    const body: unknown = JSON.parse(text);

    return body;
  } catch {
    return text;
  }
};

const rejectionOf = (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });

export const installNetwork = (answers: Record<string, Answer> = {}) => {
  const asked: AskedRequest[] = [];

  const network = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = requestOf(input, init);
    const path = new URL(request.url).pathname;
    const answer = answers[path] ?? SIGNED_IN[path] ?? answerOf(NOT_FOUND, { error: {} });
    const signal = init?.signal;

    asked.push({ method: request.method, path, body: await bodyOf(request.clone()) });

    return signal ? Promise.race([answer(), rejectionOf(signal)]) : answer();
  };

  vi.stubGlobal("fetch", vi.fn<typeof fetch>(network));
  Object.defineProperty(window.navigator, "sendBeacon", {
    configurable: true,
    value: () => true,
  });

  return {
    asked,
    askedOf: (path: string): AskedRequest[] => asked.filter((request) => request.path === path),
  };
};
