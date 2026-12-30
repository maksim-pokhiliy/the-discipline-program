import { createServer, type IncomingHttpHeaders } from "node:http";

import { z } from "zod";

import { LOOPBACK, portOf } from "./local-ports";

const HTTP_OK = 200;

const emailSchema = z.object({
  from: z.string(),
  to: z.union([z.string(), z.array(z.string())]),
  subject: z.string(),
  html: z.string(),
  text: z.string().optional(),
  reply_to: z.string().optional(),
});

export type ResendReply = { status: number; body: string } | "SILENCE" | "CUT";

export type HeardEmail = {
  headers: IncomingHttpHeaders;
  email: z.infer<typeof emailSchema>;
};

export type ScriptedResend = {
  url: string;
  heard: HeardEmail[];
  replyWith: (reply: ResendReply) => void;
  untilHeard: (operation: Promise<unknown>) => Promise<void>;
  stop: () => Promise<void>;
};

export const ACCEPTED: ResendReply = {
  status: HTTP_OK,
  body: JSON.stringify({ id: "synthetic-email-id" }),
};

export const refusalOf = (status: number, name: string, message: string): ResendReply => ({
  status,
  body: JSON.stringify({ statusCode: status, name, message }),
});

export const startScriptedResend = async (): Promise<ScriptedResend> => {
  const heard: HeardEmail[] = [];
  let reply: ResendReply = ACCEPTED;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));

      heard.push({ headers: request.headers, email: emailSchema.parse(body) });

      if (reply === "CUT") {
        request.socket.destroy();
      } else if (reply !== "SILENCE") {
        response.writeHead(reply.status, { "content-type": "application/json" }).end(reply.body);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));

  return {
    url: `http://${LOOPBACK}:${String(portOf(server.address()))}`,
    heard,
    replyWith: (next) => {
      reply = next;
    },
    untilHeard: async (operation) => {
      let isSettled = false;

      const markSettled = (): void => {
        isSettled = true;
      };

      operation.then(markSettled, markSettled);

      while (heard.length === 0 && !isSettled) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    stop: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};
