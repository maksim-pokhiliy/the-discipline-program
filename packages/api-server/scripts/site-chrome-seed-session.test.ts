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

const otherNameOnTheSameHost = (): string => {
  const address = new URL(process.env.DATABASE_URL ?? "");

  address.pathname = "/other_database";

  return address.toString();
};

const asWholeWord = (part: string): RegExp =>
  new RegExp(`(?<!\\w)${part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?!\\w)`);

const refusalOf = async (databaseUrl: string): Promise<string> => {
  try {
    await openChromeSeedSession(databaseUrl);
  } catch (error) {
    return String(error);
  }

  return "";
};

it.each([
  { place: "another host", address: otherDatabase },
  { place: "the same host under another name", address: otherNameOnTheSameHost },
])("the seed opens no session on a database of $place, and prints neither", async ({ address }) => {
  const { host, pathname } = new URL(process.env.DATABASE_URL ?? "");
  const refusal = await refusalOf(address());

  expect(refusal).toContain("refusing to run");
  [OTHER_USER, OTHER_PASSWORD, "other-host", "other_database", host, pathname.slice(1)].forEach(
    (part) => expect(refusal).not.toMatch(asWholeWord(part)),
  );
});
