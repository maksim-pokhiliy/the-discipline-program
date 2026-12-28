import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

import { isEntryPoint, runScriptCli } from "../../scripts/script-cli";

import { LOOPBACK, portOf } from "./local-ports";
import { createStubBank, type StubBank } from "./monobank-stub-bank";
import type { NextCharge } from "./monobank-stub-wire";

export type { NextCharge } from "./monobank-stub-wire";

export type MonobankStub = {
  url: string;
  chooseNextCharge: (outcome: NextCharge) => void;
  stop: () => Promise<void>;
};

const DEFAULT_PORT = 4714;

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Uint8Array[] = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
};

const answer = async (
  bank: StubBank,
  baseUrl: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const reply = await bank.replyTo({
    method: request.method ?? "GET",
    url: new URL(request.url ?? "/", baseUrl),
    body: await readBody(request),
  });

  if (reply === null) {
    request.socket.destroy();

    return;
  }

  response.writeHead(reply.status, reply.headers).end(reply.body);
};

const listen = (server: Server, port: number): Promise<void> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, resolve);
  });

const close = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
    server.closeAllConnections();
  });

export const startMonobankStub = async (config: { port: number }): Promise<MonobankStub> => {
  if (process.env.NODE_ENV === "production") {
    throw new Error("the local Monobank does not start in production");
  }

  const server = createServer();

  await listen(server, config.port);

  const url = `http://${LOOPBACK}:${String(portOf(server.address()))}`;
  const bank = createStubBank(url);

  server.on("request", (request, response) => {
    answer(bank, url, request, response).catch(() => request.socket.destroy());
  });

  return { url, chooseNextCharge: bank.chooseNextCharge, stop: () => close(server) };
};

const startFromCommandLine = async (): Promise<{ lines: string[]; isRefused: boolean }> => {
  const { url } = await startMonobankStub({ port: Number(process.argv[2] ?? DEFAULT_PORT) });

  return {
    lines: [
      `the local Monobank listens: MONOBANK_API_URL=${url}`,
      `the next charge is chosen by: POST ${url}/stub/next-charge`,
    ],
    isRefused: false,
  };
};

if (isEntryPoint(process.argv[1], import.meta.url)) {
  void runScriptCli({
    run: startFromCommandLine,
    env: process.env,
    writeLine: (line) => process.stdout.write(`${line}\n`),
    writeError: (line) => process.stderr.write(`${line}\n`),
    fail: () => {
      process.exitCode = 1;
    },
  });
}
