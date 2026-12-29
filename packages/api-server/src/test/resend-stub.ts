import { notImplemented } from "../utils";

export type ResendStub = {
  url: string;
  stop: () => Promise<void>;
};

export const startResendStub = async (_config: { port: number }): Promise<ResendStub> =>
  notImplemented("startResendStub");
