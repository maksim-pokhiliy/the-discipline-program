import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  type AddressInfo,
  connect,
  createServer as createSocketServer,
  type Server as SocketServer,
} from "node:net";

import { isEntryPoint, runScriptCli } from "../../scripts/script-cli";

export type StubRequest = {
  method: string;
  url: URL;
  headers: IncomingHttpHeaders;
  body: string;
};

export type StubReply = { status: number; headers: Record<string, string>; body: string };

type ReplyTo = (request: StubRequest) => Promise<StubReply | null>;

export type LocalServer = { url: string; stop: () => Promise<void> };

type LocalServerConfig = {
  name: string;
  port: number;
  replyTo: ReplyTo;
};

export const LOOPBACK = "127.0.0.1";

const CONNECT_TIMEOUT_MS = 1_000;
const OK = 200;

export const portOf = (address: AddressInfo | string | null): number => {
  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }

  return address.port;
};

const listen = (server: SocketServer, port: number): Promise<void> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, resolve);
  });

export const findFreePort = async (): Promise<number> => {
  const server = createSocketServer();

  await listen(server, 0);

  const port = portOf(server.address());

  await new Promise((resolve) => server.close(resolve));

  return port;
};

export const canConnect = (host: string, port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host, port, timeout: CONNECT_TIMEOUT_MS });
    const finish = (isOpen: boolean): void => {
      socket.destroy();
      resolve(isOpen);
    };

    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });

export const jsonReply = (value: unknown, status = OK): StubReply => ({
  status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(value),
});

export const htmlReply = (body: string): StubReply => ({
  status: OK,
  headers: { "content-type": "text/html; charset=utf-8" },
  body,
});

const readBody = async (request: IncomingMessage): Promise<string> => {
  const chunks: Uint8Array[] = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  return Buffer.concat(chunks).toString("utf8");
};

const answer = async (
  replyTo: ReplyTo,
  baseUrl: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  const reply = await replyTo({
    method: request.method ?? "GET",
    url: new URL(request.url ?? "/", baseUrl),
    headers: request.headers,
    body: await readBody(request),
  });

  if (reply === null) {
    request.socket.destroy();

    return;
  }

  response.writeHead(reply.status, reply.headers).end(reply.body);
};

const close = (server: Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
    server.closeAllConnections();
  });

export const startLocalServer = async (config: LocalServerConfig): Promise<LocalServer> => {
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${config.name} does not start in production`);
  }

  const server = createServer();

  await listen(server, config.port);

  const url = `http://${LOOPBACK}:${String(portOf(server.address()))}`;

  server.on("request", (request, response) => {
    answer(config.replyTo, url, request, response).catch(() => request.socket.destroy());
  });

  return { url, stop: () => close(server) };
};

export const startFromCommandLine = ({
  moduleUrl,
  defaultPort,
  start,
}: {
  moduleUrl: string;
  defaultPort: number;
  start: (port: number) => Promise<string[]>;
}): void => {
  const [, entryPath, port] = process.argv;

  if (!isEntryPoint(entryPath, moduleUrl)) {
    return;
  }

  void runScriptCli({
    run: async () => ({ lines: await start(Number(port ?? defaultPort)), isRefused: false }),
    env: process.env,
    writeLine: (line) => process.stdout.write(`${line}\n`),
    writeError: (line) => process.stderr.write(`${line}\n`),
    fail: () => {
      process.exitCode = 1;
    },
  });
};
