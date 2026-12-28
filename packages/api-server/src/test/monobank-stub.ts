export type NextCharge =
  | { kind: "PAID" }
  | { kind: "DECLINED"; failureCode: string }
  | { kind: "CHALLENGE" }
  | { kind: "HTTP_STATUS"; status: number }
  | { kind: "NO_ANSWER" }
  | { kind: "PAID_MESSAGE_LOST" };

export type MonobankStub = {
  url: string;
  chooseNextCharge: (outcome: NextCharge) => void;
  stop: () => Promise<void>;
};

export const startMonobankStub = async (_config: { port: number }): Promise<MonobankStub> => {
  throw new Error("startMonobankStub is not implemented");
};
