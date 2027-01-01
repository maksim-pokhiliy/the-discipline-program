import { expect, it } from "vitest";

import { openChromeSeedSession } from "./site-chrome-seed";

const OTHER_USER = "somebody";
const OTHER_PASSWORD = "secret-word";

const otherDatabase = (): string => {
  const address = new URL("postgres://other-host.test:6543/other_database");

  address.username = OTHER_USER;
  address.password = OTHER_PASSWORD;

  return address.toString();
};

const refusalOf = async (databaseUrl: string): Promise<string> => {
  try {
    await openChromeSeedSession(databaseUrl);
  } catch (error) {
    return String(error);
  }

  return "";
};

it("the seed opens no session on an address that is not the server's, and prints neither", async () => {
  const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
  const refusal = await refusalOf(otherDatabase());

  expect(refusal).toContain("refusing to run");
  [OTHER_USER, OTHER_PASSWORD, "other-host", "other_database", host, pathname.slice(1)].forEach(
    (part) => expect(refusal).not.toContain(part),
  );
});
