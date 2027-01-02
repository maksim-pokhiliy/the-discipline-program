import { vi } from "vitest";

type JsonReply = { status?: number; body?: unknown };

type HeldRequest = { answer: (reply: JsonReply) => void };

type RequestStub = {
  reply: (route: string, reply: JsonReply) => void;
  hold: (route: string) => HeldRequest;
  cutOff: (route: string) => void;
  sentTo: (route: string) => unknown[];
  countReads: () => number;
};

const NO_CONTENT_STATUS = 204;

const toResponse = ({ status = 200, body = {} }: JsonReply): Response =>
  new Response(status === NO_CONTENT_STATUS ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export const refusal = (
  status: number,
  code: string,
  message: string,
  rest: { details?: Record<string, unknown>; issues?: { path: string; message: string }[] } = {},
): JsonReply => ({ status, body: { error: { code, message, ...rest } } });

export const stubRequests = (): RequestStub => {
  const sent: { route: string; body: unknown }[] = [];
  const replies = new Map<string, () => Promise<Response>>();

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const route = `${init?.method ?? "GET"} ${String(input)}`;
    const body: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;

    sent.push({ route, body });

    const answer = replies.get(route);

    return answer
      ? answer()
      : toResponse(refusal(500, "INTERNAL_SERVER_ERROR", `No stubbed answer for ${route}`));
  });

  return {
    reply: (route, reply) => {
      replies.set(route, async () => toResponse(reply));
    },
    hold: (route) => {
      let release: (response: Response) => void = () => {
        throw new Error(`${route} is not held yet`);
      };
      const held = new Promise<Response>((resolve) => {
        release = resolve;
      });

      replies.set(route, () => held);

      return { answer: (reply) => release(toResponse(reply)) };
    },
    cutOff: (route) => {
      replies.set(route, async () => {
        throw new TypeError("Failed to fetch");
      });
    },
    sentTo: (route) => sent.filter((request) => request.route === route).map(({ body }) => body),
    countReads: () => sent.filter(({ route }) => route.startsWith("GET ")).length,
  };
};
