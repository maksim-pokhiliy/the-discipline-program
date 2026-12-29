import { type AddressInfo, connect, createServer } from "node:net";

export const LOOPBACK = "127.0.0.1";

const CONNECT_TIMEOUT_MS = 1_000;

export const portOf = (address: AddressInfo | string | null): number => {
  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }

  return address.port;
};

export const findFreePort = async (): Promise<number> => {
  const server = createServer();

  await new Promise<void>((resolve) => {
    server.listen(0, LOOPBACK, resolve);
  });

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
