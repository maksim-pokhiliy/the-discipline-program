import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

const CASE_FILE = fileURLToPath(new URL("./words-types.case.ts", import.meta.url));

const PREAMBLE = `
import { fillCounted, fillWords, type WordsLike } from "./words";

const en = {
  greeting: "Hi {name}, until {date}",
  plain: "Hi",
  days: { one: "{count} day to {date}", other: "{count} days to {date}" },
} as const;

type Words = WordsLike<typeof en>;
`;

const OPTIONS: ts.CompilerOptions = {
  strict: true,
  exactOptionalPropertyTypes: true,
  noUncheckedIndexedAccess: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  lib: ["lib.es2022.d.ts", "lib.dom.d.ts"],
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
};

const parsed = new Map<string, ts.SourceFile | undefined>();

const compiles = (code: string): boolean => {
  const host = ts.createCompilerHost(OPTIONS);
  const { fileExists, getSourceFile, readFile } = host;
  const source = `${PREAMBLE}\n${code}\n`;

  host.fileExists = (name) => name === CASE_FILE || fileExists(name);
  host.readFile = (name) => (name === CASE_FILE ? source : readFile(name));
  host.getSourceFile = (name, version) => {
    if (name === CASE_FILE) {
      return ts.createSourceFile(name, source, version);
    }

    if (!parsed.has(name)) {
      parsed.set(name, getSourceFile(name, version));
    }

    return parsed.get(name);
  };

  const program = ts.createProgram([CASE_FILE], OPTIONS, host);

  return ts.getPreEmitDiagnostics(program).length === 0;
};

const wordsOf = (changes: Record<string, string>): string => {
  const entries = {
    greeting: `"Привіт, {name}, до {date}"`,
    plain: `"Привіт"`,
    days: `{ one: "{count} день до {date}", few: "{count} дні до {date}", other: "{count} дня до {date}" }`,
    ...changes,
  };
  const body = Object.entries(entries)
    .filter(([, value]) => value !== "")
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");

  return `export const words: Words = { ${body} };`;
};

describe("a set that has to follow the English one", { timeout: 60_000 }, () => {
  it("compiles with the same keys and places, in any order", () => {
    expect(compiles(wordsOf({}))).toBe(true);
    expect(compiles(wordsOf({ greeting: `"До {date}: привіт, {name}"` }))).toBe(true);
  });

  it.each([
    ["lacks a key", { plain: "" }],
    ["has a key too many", { extra: `"Ще"` }],
    ["lacks a place of a text", { greeting: `"Привіт, {name}"` }],
    ["lacks a place of a counted text", { days: `{ other: "{count} дня" }` }],
    ["lacks the form for the others", { days: `{ one: "{count} день до {date}" }` }],
  ])("does not compile when it %s", (_name, changes) => {
    expect(compiles(wordsOf(changes))).toBe(false);
  });
});

describe("a call that fills a text", { timeout: 60_000 }, () => {
  it.each([
    ["with a value for each place", `fillWords(en.greeting, { name: "Olha", date: "today" });`],
    ["with a count and the other place", `fillCounted(en.days, 5, "uk-UA", { date: "today" });`],
  ])("compiles %s", (_name, call) => {
    expect(compiles(call)).toBe(true);
  });

  it.each([
    ["without a value of a place", `fillWords(en.greeting, { name: "Olha" });`],
    [
      "with a value of no place",
      `fillWords(en.greeting, { name: "Olha", date: "today", program: "Base" });`,
    ],
    ["without the other place of a counted text", `fillCounted(en.days, 5, "uk-UA");`],
  ])("does not compile %s", (_name, call) => {
    expect(compiles(call)).toBe(false);
  });
});
