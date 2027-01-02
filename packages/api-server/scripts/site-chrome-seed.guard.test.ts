import { describe, expect, it, vi } from "vitest";

import { runChromeSeed, type RunChromeSeedDeps } from "./site-chrome-seed";

const HOSTNAME = "db.example-target.invalid";
const DATABASE = "platform";
const DSN = `${"postgresql:"}//filler:hunter2@${HOSTNAME}:5432/${DATABASE}`;
const HOST = `--expect-host=${HOSTNAME}:5432`;
const NAME = `--expect-database=${DATABASE}`;

const REFUSALS = [
  { run: "no host", flags: [NAME], message: "--expect-host=" },
  { run: "no database", flags: [HOST], message: "--expect-database=" },
  {
    run: "another host",
    flags: ["--expect-host=db.somewhere-else.invalid:5432", NAME],
    message: "refusing to run",
  },
  {
    run: "another database",
    flags: [HOST, "--expect-database=rehearsal"],
    message: "refusing to run",
  },
  { run: "an unknown flag", flags: [HOST, NAME, "--force"], message: "--force" },
  { run: "a write with no plan", flags: [HOST, NAME, "--write"], message: "--expect-plan=" },
];

describe("runChromeSeed, the target guard", () => {
  it.each(REFUSALS)("refuses $run and opens no session", async ({ flags, message }) => {
    const openSession = vi.fn<RunChromeSeedDeps["openSession"]>();

    await expect(
      runChromeSeed({
        argv: ["node", "site-chrome-seed.ts", ...flags],
        env: { DATABASE_URL: DSN },
        openSession,
      }),
    ).rejects.toThrow(message);
    expect(openSession).not.toHaveBeenCalled();
  });
});
