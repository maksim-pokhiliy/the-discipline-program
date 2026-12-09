import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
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

import { fontFamilyList } from "../test/font-family-list";

const LOADER_PATH = "packages/mui/src/fonts/index.ts";
const FONT_STACKS_PATH = "packages/mui/src/fonts/font-stacks.ts";
const STORYBOOK_HEAD_PATH = "apps/storybook/.storybook/preview-head.html";
const SWAP_SURFACE: readonly string[] = [LOADER_PATH, FONT_STACKS_PATH, STORYBOOK_HEAD_PATH];

const SCANNED_EXTENSIONS: ReadonlySet<string> = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".css",
  ".scss",
  ".html",
  ".json",
  ".mdx",
  ".svg",
  ".yml",
  ".yaml",
  ".sql",
]);

const UNSCANNED_PREFIXES: readonly string[] = ["initiatives/"];

const NEXT_FONT_GOOGLE = "next/font/google";
const PRELOADED_SUBSETS: readonly string[] = ["latin", "cyrillic"];
const FONT_DISPLAY_SWAP = "swap";
const PRELOAD_ON = "true";
const GENERIC_FONT_FAMILY = "sans-serif";
const FIXTURE_FAMILY = "Acme Grotesk";
const FIXTURE_ONE_WORD_FAMILY = "Acme";
const QUOTED_ITEM = /["']([^"']*)["']/g;
const NAMED_IMPORTS = /^\{([^}]*)\}$/;
const HTML_DOCUMENT = "text/html";
const CSS_COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/g;
const GOOGLE_FONTS_STYLESHEET = /(?:https?:)?\/\/fonts\.googleapis\.com\/css2?\?[^"'\s<>)]+/gi;
const STYLESHEET_URL_BASE = "https://localhost/";
const GOOGLE_FONTS_WEIGHTED_FAMILY = /^([^:]+):wght@(\d+(?:;\d+)*)$/;

type FontRole = {
  role: "base" | "display";
  family: string;
  variable: "--font-base" | "--font-display";
  stack: string;
  weights: readonly string[];
};

type GoogleFontsFamily = {
  family: string;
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

const importedNames = (clause: string): readonly string[] => {
  const specifiers = NAMED_IMPORTS.exec(clause.trim())?.[1];

  if (specifiers === undefined) {
    return [clause.trim()];
  }

  return specifiers
    .split(",")
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier !== "");
};

const nextFontImports = (source: string): readonly string[] =>
  [
    ...source.matchAll(
      new RegExp(`import\\s+([^;"']*?)\\s*from\\s*["']${escapeRegExp(NEXT_FONT_GOOGLE)}["']`, "g"),
    ),
  ].flatMap((match) => importedNames(match[1] ?? ""));

const loaderCallCount = (source: string, identifier: string): number =>
  [...source.matchAll(new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}\\s*\\(`, "g"))].length;

const loaderCallOptions = (source: string, identifier: string): string | undefined =>
  new RegExp(`(?<![\\w$])${escapeRegExp(identifier)}\\(\\{([\\s\\S]*?)\\}\\)`).exec(source)?.[1];

const quotedValue = (options: string, key: string): string | undefined =>
  new RegExp(`\\b${escapeRegExp(key)}:\\s*["']([^"']*)["']`).exec(options)?.[1];

const literalValue = (options: string, key: string): string | undefined =>
  new RegExp(`\\b${escapeRegExp(key)}:\\s*([^,\\s}]+)`).exec(options)?.[1];

const quotedList = (options: string, key: string): readonly string[] => {
  const list = new RegExp(`\\b${escapeRegExp(key)}:\\s*\\[([^\\]]*)\\]`).exec(options)?.[1];

  return [...(list ?? "").matchAll(QUOTED_ITEM)].map((match) => match[1] ?? "");
};

const parseHtmlDocument = (html: string): Document =>
  new DOMParser().parseFromString(html, HTML_DOCUMENT);

const styleTextWithoutComments = (head: Document): string =>
  [...head.querySelectorAll("style")]
    .map(({ textContent }) => (textContent ?? "").replace(CSS_COMMENT, ""))
    .join("\n");

const linkHrefs = (head: Document): readonly string[] =>
  [...head.querySelectorAll("link[href]")].map((link) => link.getAttribute("href") ?? "");

const customPropertyValues = (css: string, property: string): readonly string[] =>
  [...css.matchAll(new RegExp(`(?<![\\w-])${escapeRegExp(property)}\\s*:([^;}]*)`, "g"))].map(
    ([, value = ""]) => value,
  );

const googleFontsStylesheets = (sources: readonly string[]): readonly URL[] =>
  sources.flatMap((source) =>
    [...source.matchAll(GOOGLE_FONTS_STYLESHEET)].map(([url]) => new URL(url, STYLESHEET_URL_BASE)),
  );

const parseGoogleFontsFamily = (parameter: string): GoogleFontsFamily => {
  const [, family = parameter, weights = ""] = GOOGLE_FONTS_WEIGHTED_FAMILY.exec(parameter) ?? [];

  return { family, weights: weights === "" ? [] : weights.split(";") };
};

const readRepositoryFile = (path: string): string =>
  readFileSync(join(REPOSITORY_ROOT, path), "utf8");

const workingTreeSourceFiles = (root: string): readonly string[] =>
  execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((path) => SCANNED_EXTENSIONS.has(extname(path)))
    .filter((path) => !UNSCANNED_PREFIXES.some((prefix) => path.startsWith(prefix)))
    .filter((path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true);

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

    it("imports exactly the two role loaders from next/font/google", () => {
      expect([...nextFontImports(loader)].sort()).toEqual(
        FONT_ROLES.map(({ family }) => loaderIdentifier(family)).sort(),
      );
    });

    it.each(FONT_ROLES)("calls the $role family's loader exactly once", ({ family }) => {
      expect(loaderCallCount(loader, loaderIdentifier(family))).toBe(1);
    });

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
      `preloads exactly the ${PRELOADED_SUBSETS.join(" and ")} subsets of the $role family`,
      ({ family }) => {
        const options = loaderCallOptions(loader, loaderIdentifier(family));

        expect(options).toBeDefined();
        expect(quotedList(options ?? "", "subsets")).toEqual(PRELOADED_SUBSETS);
      },
    );

    it.each(FONT_ROLES)(`sets display ${FONT_DISPLAY_SWAP} on the $role family`, ({ family }) => {
      const options = loaderCallOptions(loader, loaderIdentifier(family));

      expect(options).toBeDefined();
      expect(quotedValue(options ?? "", "display")).toBe(FONT_DISPLAY_SWAP);
    });

    it.each(FONT_ROLES)("never turns preloading off for the $role family", ({ family }) => {
      const options = loaderCallOptions(loader, loaderIdentifier(family));

      expect(options).toBeDefined();
      expect([undefined, PRELOAD_ON]).toContain(literalValue(options ?? "", "preload"));
    });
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
    const head = parseHtmlDocument(readRepositoryFile(STORYBOOK_HEAD_PATH));
    const style = styleTextWithoutComments(head);
    const stylesheets = googleFontsStylesheets([...linkHrefs(head), style]);
    const families = stylesheets.flatMap((stylesheet) =>
      stylesheet.searchParams.getAll("family").map(parseGoogleFontsFamily),
    );

    it("loads exactly the pairing's two families from Google Fonts", () => {
      expect(families.map(({ family }) => family).sort()).toEqual(
        FONT_ROLES.map(({ family }) => family).sort(),
      );
    });

    it.each(FONT_ROLES)(
      "loads the $role family from Google Fonts in exactly the role's weights",
      ({ family, weights }) => {
        expect(
          families.filter((entry) => entry.family === family).map((entry) => entry.weights),
        ).toEqual([weights]);
      },
    );

    it(`asks Google Fonts for display ${FONT_DISPLAY_SWAP}`, () => {
      expect(stylesheets).not.toHaveLength(0);
      expect(stylesheets.map((stylesheet) => stylesheet.searchParams.get("display"))).toEqual(
        stylesheets.map(() => FONT_DISPLAY_SWAP),
      );
    });

    it.each(FONT_ROLES)(
      "declares $variable exactly once, bound to the $role family",
      ({ family, variable }) => {
        expect(customPropertyValues(style, variable).map(fontFamilyList)).toEqual([[family]]);
      },
    );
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

    it("finds either family in exactly the swap-surface files among the working tree's source files", () => {
      const naming = workingTreeSourceFiles(REPOSITORY_ROOT).filter((path) => {
        const source = readRepositoryFile(path);

        return familyPatterns.some((pattern) => pattern.test(source));
      });

      expect([...naming].sort()).toEqual([...SWAP_SURFACE].sort());
    });
  });
});
