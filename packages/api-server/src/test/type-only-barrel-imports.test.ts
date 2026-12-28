import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const RULE = "no-restricted-syntax";

const eslint = new ESLint({ cwd: PACKAGE_ROOT });

const reportsOf = async (file: string, importLine: string): Promise<string[]> => {
  const results = await eslint.lintText(`${importLine}\n`, { filePath: join(PACKAGE_ROOT, file) });

  return results.flatMap(({ messages }) =>
    messages.filter(({ ruleId }) => ruleId === RULE).map(({ message }) => message),
  );
};

const TEST_FILE = "src/endpoints/billing/probe.test.ts";
const TEST_SUPPORT_FILE = "src/test/probe.ts";
const SOURCE_FILE = "src/endpoints/billing/probe.ts";

const REPORTED: [name: string, file: string, importLine: string][] = [
  ["payment, in a test", TEST_FILE, 'import { type A } from "../../infrastructure/payment";'],
  ["storage, in a test", TEST_FILE, 'import { type A } from "../../infrastructure/storage";'],
  [
    "legacy-mobile, in a test",
    TEST_FILE,
    'import { type A, type B } from "../../infrastructure/legacy-mobile";',
  ],
  [
    "storage, in a support file of the tests",
    TEST_SUPPORT_FILE,
    'import { type A } from "../infrastructure/storage";',
  ],
];

const ACCEPTED: [name: string, file: string, importLine: string][] = [
  [
    "a type import of the barrel",
    TEST_FILE,
    'import type { A } from "../../infrastructure/payment";',
  ],
  [
    "a mixed import with a value",
    TEST_FILE,
    'import { type A, b } from "../../infrastructure/payment";',
  ],
  [
    "the same import of another barrel",
    TEST_FILE,
    'import { type A } from "../../infrastructure/email";',
  ],
  [
    "the inline form in a file that is not a test",
    SOURCE_FILE,
    'import { type A } from "../../infrastructure/payment";',
  ],
];

describe("an import that takes only inline types from a barrel that reads its variables", () => {
  it.each(REPORTED)("is reported for %s, with the form to write", async (_name, file, line) => {
    expect(await reportsOf(file, line)).toEqual([expect.stringContaining("import type {")]);
  });
});

describe("the imports the rule leaves alone", () => {
  it.each(ACCEPTED)("hold %s", async (_name, file, line) => {
    expect(await reportsOf(file, line)).toEqual([]);
  });
});
