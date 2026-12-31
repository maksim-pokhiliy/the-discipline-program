import { type LocalServer, startFromCommandLine, startLocalServer } from "./local-ports";
import { createStubBank } from "./monobank-stub-bank";
import type { NextCharge } from "./monobank-stub-wire";

export type { NextCharge } from "./monobank-stub-wire";

export type MonobankStub = LocalServer & { chooseNextCharge: (outcome: NextCharge) => void };

const DEFAULT_PORT = 4714;

export const startMonobankStub = async ({ port }: { port: number }): Promise<MonobankStub> => {
  const bank = createStubBank();
  const server = await startLocalServer({
    name: "the local Monobank",
    port,
    replyTo: bank.replyTo,
  });

  return { ...server, chooseNextCharge: bank.chooseNextCharge };
};

startFromCommandLine({
  moduleUrl: import.meta.url,
  defaultPort: DEFAULT_PORT,
  start: async (port) => {
    const { url } = await startMonobankStub({ port });

    return [
      `the local Monobank listens: MONOBANK_API_URL=${url}`,
      `the next charge is chosen by: POST ${url}/stub/next-charge`,
      `the next press of "Pay" is chosen by: POST ${url}/stub/next-page`,
      `a paid invoice is returned by: POST ${url}/stub/refund`,
    ];
  },
});
