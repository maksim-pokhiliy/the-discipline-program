import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  FONT_FAMILY_BASE,
  FONT_FAMILY_DISPLAY,
  FONT_STACK_BASE,
  FONT_STACK_BASE_STANDALONE,
  FONT_STACK_DISPLAY,
} from "@repo/mui/font-stacks";

const LOADER_PATH = "packages/mui/src/fonts/index.ts";
const FONT_STACKS_PATH = "packages/mui/src/fonts/font-stacks.ts";
const STORYBOOK_HEAD_PATH = "apps/storybook/.storybook/preview-head.html";
const SWAP_SURFACE: readonly string[] = [LOADER_PATH, FONT_STACKS_PATH, STORYBOOK_HEAD_PATH];

const SCANNED_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".css",
  ".scss",
  ".html",
  ".json",
]);

const UNSCANNED_PREFIXES: readonly string[] = ["initiatives/", "docs/"];

const FORMER_FAMILY_SITES: readonly string[] = [
  "packages/mui/src/theme/typography.ts",
  "packages/mui/src/theme/components/toggle-button.ts",
  "packages/ui/src/components/form-section/form-section.tsx",
  "packages/ui/src/components/form-pill/form-pill.tsx",
  "packages/ui/src/components/error-pages/global-error-page-content.tsx",
];

const NEXT_FONT_GOOGLE = "next/font/google";
const PRELOADED_SUBSETS: readonly string[] = ["latin", "cyrillic"];
const GENERIC_FONT_FAMILY = "sans-serif";
const FIXTURE_FAMILY = "Acme Grotesk";
const FIXTURE_ONE_WORD_FAMILY = "Acme";
const QUOTED_ITEM = /["']([^"']*)["']/g;

type FontRole = {
  role: "base" | "display";
  family: string;
  variable: "--font-base" | "--font-display";
  stack: string;
  weights: readonly string[];
};

const FONT_ROLES: readonly FontRole[] = [
  {
    role: "base",
    family: FONT_FAMILY_BASE,
    variable: "--font-base",
    stack: FONT_STACK_BASE,
    weights: ["300", "400", "500", "600", "700"],
  },
  {
    role: "display",
    family: FONT_FAMILY_DISPLAY,
    variable: "--font-display",
    stack: FONT_STACK_DISPLAY,
    weights: ["600", "700", "800"],
  },
];

const REPOSITORY_ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  encoding: "utf8",
}).trim();

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const familyNamePattern = (family: string): RegExp =>
  new RegExp(
    `(?<![a-z])${family.trim().split(/\s+/).map(escapeRegExp).join("[\\s_+-]")}(?![a-z])`,
    "i",
  );

const loaderIdentifier = (family: string): string => family.replaceAll(" ", "_");

const googleFontsFamily = (family: string): string => family.replaceAll(" ", "+");

const nextFontImports = (source: string): readonly string[] => {
  const specifiers = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*["']${escapeRegExp(NEXT_FONT_GOOGLE)}["']`,
  ).exec(source)?.[1];

  return (specifiers ?? "")
    .split(",")
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier !== "");
};

const loaderCallOptions = (source: string, identifier: string): string | undefined =>
  new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}\\(\\{([\\s\\S]*?)\\}\\)`).exec(source)?.[1];

const quotedValue = (options: string, key: string): string | undefined =>
  new RegExp(`\\b${escapeRegExp(key)}:\\s*["']([^"']*)["']`).exec(options)?.[1];

const quotedList = (options: string, key: string): readonly string[] => {
  const list = new RegExp(`\\b${escapeRegExp(key)}:\\s*\\[([^\\]]*)\\]`).exec(options)?.[1];

  return [...(list ?? "").matchAll(QUOTED_ITEM)].map((match) => match[1] ?? "");
};

const readRepositoryFile = (path: string): string =>
  readFileSync(join(REPOSITORY_ROOT, path), "utf8");

const trackedSourceFiles = (root: string): readonly string[] =>
  execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((path) => SCANNED_EXTENSIONS.has(extname(path)))
    .filter((path) => !UNSCANNED_PREFIXES.some((prefix) => path.startsWith(prefix)));

describe("font swap surface", () => {
  describe("familyNamePattern", () => {
    it.each([
      `font-family: "${FIXTURE_FAMILY}", sans-serif;`,
      "Acme_Grotesk({",
      "family=Acme+Grotesk:wght@400",
      "@fontsource/acme-grotesk",
      "ACME GROTESK",
      "Acme_Grotesk_Condensed",
    ])("finds the family in %s", (text) => {
      expect(familyNamePattern(FIXTURE_FAMILY).test(text)).toBe(true);
    });

    it.each(["Acme Grotesque", "AcmeGrotesk", "Acme Groteskish", "xAcme Grotesk"])(
      "does not find the family in %s",
      (text) => {
        expect(familyNamePattern(FIXTURE_FAMILY).test(text)).toBe(false);
      },
    );

    it("finds a one-word family only as a whole word", () => {
      expect(familyNamePattern(FIXTURE_ONE_WORD_FAMILY).test(`"Acme", sans-serif`)).toBe(true);
      expect(familyNamePattern(FIXTURE_ONE_WORD_FAMILY).test("Acmeville")).toBe(false);
    });
  });

  describe("the loader", () => {
    const loader = readRepositoryFile(LOADER_PATH);

    it.each(FONT_ROLES)(
      "loads the $role family from next/font/google into $variable",
      ({ family, variable }) => {
        const identifier = loaderIdentifier(family);
        const options = loaderCallOptions(loader, identifier);

        expect(nextFontImports(loader)).toContain(identifier);
        expect(options).toBeDefined();
        expect(quotedValue(options ?? "", "variable")).toBe(variable);
      },
    );

    it.each(FONT_ROLES)(
      "loads the $role family in the weights the pairing keeps",
      ({ family, weights }) => {
        const options = loaderCallOptions(loader, loaderIdentifier(family));

        expect(options).toBeDefined();
        expect(quotedList(options ?? "", "weight")).toEqual(weights);
      },
    );

    it.each(FONT_ROLES)(
      "preloads exactly the latin and cyrillic subsets of the $role family",
      ({ family }) => {
        const options = loaderCallOptions(loader, loaderIdentifier(family));

        expect(options).toBeDefined();
        expect(quotedList(options ?? "", "subsets")).toEqual(PRELOADED_SUBSETS);
      },
    );
  });

  describe("the font stacks", () => {
    it.each(FONT_ROLES)(
      "starts the $role stack with $variable and names the $role family",
      ({ family, variable, stack }) => {
        expect(stack).toMatch(new RegExp(`^var\\(${escapeRegExp(variable)}\\)`));
        expect(stack).toContain(`"${family}"`);
        expect(stack).toMatch(new RegExp(`${escapeRegExp(GENERIC_FONT_FAMILY)}$`));
      },
    );

    it("names the base family without a CSS variable in the standalone stack", () => {
      expect(FONT_STACK_BASE_STANDALONE).not.toContain("var(");
      expect(FONT_STACK_BASE_STANDALONE).toMatch(
        new RegExp(`^"${escapeRegExp(FONT_FAMILY_BASE)}"`),
      );
      expect(FONT_STACK_BASE_STANDALONE).toMatch(
        new RegExp(`${escapeRegExp(GENERIC_FONT_FAMILY)}$`),
      );
    });
  });

  describe("Storybook's head", () => {
    const head = readRepositoryFile(STORYBOOK_HEAD_PATH);

    it.each(FONT_ROLES)(
      "loads the $role family from Google Fonts in the loader's weights",
      ({ family, weights }) => {
        expect(head).toContain(`family=${googleFontsFamily(family)}:wght@${weights.join(";")}`);
      },
    );

    it.each(FONT_ROLES)("binds $variable to the $role family", ({ family, variable }) => {
      expect(head).toMatch(
        new RegExp(`${escapeRegExp(variable)}:\\s*["']${escapeRegExp(family)}["']`),
      );
    });
  });

  describe("the repository", () => {
    const familyPatterns = FONT_ROLES.map(({ family }) => familyNamePattern(family));

    it("names both families in every swap-surface file", () => {
      const incomplete = SWAP_SURFACE.filter((path) => {
        const source = readRepositoryFile(path);

        return !familyPatterns.every((pattern) => pattern.test(source));
      });

      expect(incomplete).toEqual([]);
    });

    it("scans the files that named the family before this step", () => {
      const scanned = trackedSourceFiles(REPOSITORY_ROOT);

      expect(FORMER_FAMILY_SITES.filter((path) => !scanned.includes(path))).toEqual([]);
    });

    it("names neither family in any other tracked source file", () => {
      const offenders = trackedSourceFiles(REPOSITORY_ROOT)
        .filter((path) => !SWAP_SURFACE.includes(path))
        .filter((path) => {
          const source = readRepositoryFile(path);

          return familyPatterns.some((pattern) => pattern.test(source));
        });

      expect(offenders).toEqual([]);
    });
  });
});
