import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { dirname, extname, join, posix } from "node:path";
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
import { type GoogleFontsAxisTuple, parseGoogleFontsFamily } from "../test/google-fonts-family";
import {
  joinedClassNames,
  type LiteralValue,
  moduleImports,
  nextFontCalls,
  nextFontDeclarations,
} from "../test/next-font-calls";

const LOADER_PATH = "packages/mui/src/fonts/index.ts";
const COMPOSITION_MODULE_PATH = "packages/mui/src/fonts/font-display.module.css";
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
const NEXT_FONT_LOCAL = "next/font/local";
const FONT_VARIABLES_BINDING = "fontVariables";
const VARIABLE_CLASS = "variable";
const BASE_VARIABLE = "--font-base";
const DISPLAY_VARIABLE = "--font-display";
const BASE_OPTION_KEYS = ["display", "subsets", "variable"];
const BASE_WEIGHTS = ["300", "400", "500", "600", "700"];
const DISPLAY_COMPOSITION_ORDER = [
  "cyrillic",
  "cyrillic-ext",
  "latin-ext",
  "vietnamese",
  "latin",
] as const;
const DISPLAY_REQUIRED_OPTIONS = [
  "declarations",
  "display",
  "preload",
  "src",
  "variable",
  "weight",
];
const ADJUST_FONT_FALLBACK_OPTION = "adjustFontFallback";
const FALLBACK_OPTION = "fallback";
const DISPLAY_PRELOADED_SUBSETS = ["latin", "cyrillic", "cyrillic-ext"];
const DISPLAY_WEIGHT_RANGE = { lowest: "600", highest: "800" };
const STORYBOOK_WEIGHT_RANGE = `${DISPLAY_WEIGHT_RANGE.lowest}..${DISPLAY_WEIGHT_RANGE.highest}`;
const DISPLAY_WIDTH = "50";
const DISPLAY_FILE_EXTENSION = ".woff2";
const DISPLAY_LICENCE = "OFL.txt";
const DISPLAY_SHA256 = {
  latin: "1c069293c03919eb2ae6869c8eff44f93a99a22964161abcd170b8a6f082a028",
  cyrillic: "94f0be591cc80e287be5ef3073e2134bc51441b34921d69790e959810f3f95e6",
  "latin-ext": "7dc4001cfc1e3aa1c1d9b6ed3d2f00f131994997e66eb2e43a1fa97cabed59a2",
  "cyrillic-ext": "b73c02e1850002eec0b755f6a089515f3e96d7b858eab418020bc4ebd0cf7fdf",
  vietnamese: "169810a758c12207ba73e69c57db2b0dc1e23577be73be913b95103786666aa7",
  [DISPLAY_LICENCE]: "458d52d8460dc5cb0f6b84cdd7285ef84dbded64183516d156e9bc15cb6c1349",
};
const UNICODE_RANGE_PROP = "unicode-range";
const FONT_FAMILY_PROP = "font-family";
const BASE_PRELOADED_SUBSETS: readonly string[] = ["latin", "cyrillic"];
const FONT_DISPLAY_SWAP = "swap";
const GENERIC_FONT_FAMILY = "sans-serif";
const FIXTURE_FAMILY = "Acme Grotesk";
const FIXTURE_ONE_WORD_FAMILY = "Acme";
const HTML_DOCUMENT = "text/html";
const CSS_COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/g;
const GOOGLE_FONTS_STYLESHEET = /(?:https?:)?\/\/fonts\.googleapis\.com\/css2?\?[^"'\s<>)]+/gi;
const STYLESHEET_URL_BASE = "https://localhost/";
const CLASS_SELECTOR = /^\s*\.([\w-]+)\s*\{([^{}]*)\}\s*$/;

type FontRole = {
  role: "base" | "display";
  family: string;
  variable: typeof BASE_VARIABLE | typeof DISPLAY_VARIABLE;
  stack: string;
  googleFontsTuples: readonly GoogleFontsAxisTuple[];
};

const FONT_ROLES: readonly FontRole[] = [
  {
    role: "base",
    family: FONT_FAMILY_BASE,
    variable: BASE_VARIABLE,
    stack: FONT_STACK_BASE,
    googleFontsTuples: BASE_WEIGHTS.map((wght) => ({ wght })),
  },
  {
    role: "display",
    family: FONT_FAMILY_DISPLAY,
    variable: DISPLAY_VARIABLE,
    stack: FONT_STACK_DISPLAY,
    googleFontsTuples: [
      {
        wdth: DISPLAY_WIDTH,
        wght: STORYBOOK_WEIGHT_RANGE,
      },
    ],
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

const withoutCssComments = (css: string): string => css.replace(CSS_COMMENT, "");

const displayCallSubset = (src: LiteralValue | undefined) =>
  typeof src === "string"
    ? DISPLAY_COMPOSITION_ORDER.find((subset) =>
        src.endsWith(`-${subset}${DISPLAY_FILE_EXTENSION}`),
      )
    : undefined;

const repositoryPath = (specifier: string): string =>
  posix.join(posix.dirname(LOADER_PATH), specifier);

const parseHtmlDocument = (html: string): Document =>
  new DOMParser().parseFromString(html, HTML_DOCUMENT);

const styleTextWithoutComments = (head: Document): string =>
  [...head.querySelectorAll("style")]
    .map(({ textContent }) => withoutCssComments(textContent ?? ""))
    .join("\n");

const linkHrefs = (head: Document): readonly string[] =>
  [...head.querySelectorAll("link[href]")].map((link) => link.getAttribute("href") ?? "");

const customPropertyValues = (css: string, property: string): readonly string[] =>
  [...css.matchAll(new RegExp(`(?<![\\w-])${escapeRegExp(property)}\\s*:([^;}]*)`, "g"))].map(
    ([, value = ""]) => value,
  );

const googleFontsStylesheets = (hrefs: readonly string[], css: string): readonly string[] => [
  ...hrefs.filter((href) => href.match(GOOGLE_FONTS_STYLESHEET)),
  ...[...css.matchAll(GOOGLE_FONTS_STYLESHEET)].map(([url]) => url),
];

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

  const loader = readRepositoryFile(LOADER_PATH);
  const imports = moduleImports(loader);
  const calls = nextFontCalls(loader);
  const baseIdentifier = loaderIdentifier(FONT_FAMILY_BASE);
  const baseCalls = calls.filter((call) => call.module === NEXT_FONT_GOOGLE);
  const baseCall = baseCalls[0];
  const displayCalls = calls.filter((call) => call.module === NEXT_FONT_LOCAL);
  const fallbackCalls = displayCalls.filter((call) => call.options.adjustFontFallback !== false);

  describe("the base family's loader", () => {
    it(`imports exactly the base family's loader from ${NEXT_FONT_GOOGLE}`, () => {
      expect(imports.filter((entry) => entry.module === NEXT_FONT_GOOGLE)).toStrictEqual([
        {
          module: NEXT_FONT_GOOGLE,
          namedImports: [{ imported: baseIdentifier, local: baseIdentifier }],
          defaultBinding: undefined,
          namespaceBinding: undefined,
        },
      ]);
    });

    it("calls the base family's loader exactly once, as a variable initializer", () => {
      expect(baseCalls.map(({ imported }) => imported)).toEqual([baseIdentifier]);
      expect(baseCall?.binding).toBeDefined();
      expect(baseCall?.isModuleConst).toBe(true);
    });

    it(`loads the base family into ${BASE_VARIABLE}`, () => {
      expect(baseCall?.options.variable).toBe(BASE_VARIABLE);
    });

    it(`preloads exactly the ${BASE_PRELOADED_SUBSETS.join(" and ")} subsets of the base family`, () => {
      expect(baseCall?.options.subsets).toEqual(BASE_PRELOADED_SUBSETS);
    });

    it(`sets display ${FONT_DISPLAY_SWAP} on the base family`, () => {
      expect(baseCall?.options.display).toBe(FONT_DISPLAY_SWAP);
    });

    it(`loads the base family with no option besides ${BASE_OPTION_KEYS.join(", ")}`, () => {
      expect([...(baseCall?.optionKeys ?? [])].sort()).toEqual(BASE_OPTION_KEYS);
    });
  });

  describe("the display family's loader", () => {
    it(`imports only a default loader from ${NEXT_FONT_LOCAL}`, () => {
      expect(imports.filter((entry) => entry.module === NEXT_FONT_LOCAL)).toStrictEqual([
        {
          module: NEXT_FONT_LOCAL,
          defaultBinding: expect.any(String),
          namespaceBinding: undefined,
          namedImports: [],
        },
      ]);
    });

    it("calls the local loader once per subset of the display cut, each as a variable initializer", () => {
      expect(displayCalls.map(({ options }) => displayCallSubset(options.src)).sort()).toEqual(
        [...DISPLAY_COMPOSITION_ORDER].sort(),
      );
      for (const call of displayCalls) {
        expect(call.binding).toBeDefined();
        expect(call.isModuleConst).toBe(true);
      }
    });

    it("keeps every display file and its licence in the repository", () => {
      const trackedFiles = new Set(
        execFileSync("git", ["ls-files", "-z", "--", posix.dirname(LOADER_PATH)], {
          cwd: REPOSITORY_ROOT,
          encoding: "utf8",
        }).split("\0"),
      );

      for (const { options } of displayCalls) {
        const src = options.src;

        const subset = displayCallSubset(src);

        if (typeof src !== "string" || posix.isAbsolute(src) || !subset) {
          throw new Error("Expected a relative path to a display subset file");
        }

        const path = repositoryPath(src);

        expect(path.startsWith(`${posix.dirname(LOADER_PATH)}/`)).toBe(true);
        for (const [file, expectedHash] of [
          [path, DISPLAY_SHA256[subset]],
          [posix.join(posix.dirname(path), DISPLAY_LICENCE), DISPLAY_SHA256[DISPLAY_LICENCE]],
        ] as const) {
          expect(trackedFiles.has(file), file).toBe(true);
          expect(
            statSync(join(REPOSITORY_ROOT, file), { throwIfNoEntry: false })?.isFile(),
            file,
          ).toBe(true);
          const bytes = readFileSync(join(REPOSITORY_ROOT, file));

          expect(createHash("sha256").update(bytes).digest("hex"), file).toBe(expectedHash);
        }
      }
    });

    it("binds each display call to the display variable named after its subset", () => {
      for (const { options } of displayCalls) {
        expect(options.variable).toBe(`${DISPLAY_VARIABLE}-${displayCallSubset(options.src)}`);
      }
    });

    it("binds exactly the base variable and the display variables in the loader", () => {
      expect(calls.map(({ options }) => options.variable).sort()).toEqual(
        [
          BASE_VARIABLE,
          ...DISPLAY_COMPOSITION_ORDER.map((subset) => `${DISPLAY_VARIABLE}-${subset}`),
        ].sort(),
      );
    });

    it(`declares no ${FONT_FAMILY_PROP} on any display call`, () => {
      for (const call of displayCalls) {
        expect(nextFontDeclarations(call)?.map(({ prop }) => prop.toLowerCase())).not.toContain(
          FONT_FAMILY_PROP,
        );
      }
    });

    it(`declares a ${UNICODE_RANGE_PROP} and no other descriptor on each display call`, () => {
      for (const call of displayCalls) {
        expect(nextFontDeclarations(call)).toEqual([
          { prop: UNICODE_RANGE_PROP, value: expect.stringMatching(/\S/) },
        ]);
      }
    });

    it(`sets every display face to the weights ${DISPLAY_WEIGHT_RANGE.lowest} ${DISPLAY_WEIGHT_RANGE.highest}`, () => {
      for (const { options } of displayCalls) {
        expect(options.weight).toBe(
          `${DISPLAY_WEIGHT_RANGE.lowest} ${DISPLAY_WEIGHT_RANGE.highest}`,
        );
      }
    });

    it(`sets display ${FONT_DISPLAY_SWAP} on every display call`, () => {
      for (const { options } of displayCalls) {
        expect(options.display).toBe(FONT_DISPLAY_SWAP);
      }
    });

    it(`preloads exactly the ${DISPLAY_PRELOADED_SUBSETS.join(", ")} subsets of the display family`, () => {
      const preloaded = displayCalls.filter(({ options }) => options.preload !== false);

      expect(preloaded.map(({ options }) => displayCallSubset(options.src)).sort()).toEqual(
        [...DISPLAY_PRELOADED_SUBSETS].sort(),
      );
    });

    it("keeps the adjusted fallback on exactly one display call and turns it off on the others", () => {
      expect(fallbackCalls).toHaveLength(1);
    });

    it("omits explicit fallback families from every display call", () => {
      for (const { optionKeys } of displayCalls) {
        expect(optionKeys).not.toContain(FALLBACK_OPTION);
      }
    });

    it("allows only the required display options and an optional literal false fallback adjustment", () => {
      for (const { optionKeys, options } of displayCalls) {
        const expected = [...DISPLAY_REQUIRED_OPTIONS];

        if (optionKeys.includes(ADJUST_FONT_FALLBACK_OPTION)) {
          expected.push(ADJUST_FONT_FALLBACK_OPTION);
          expect(options[ADJUST_FONT_FALLBACK_OPTION]).toBe(false);
        }

        expect([...optionKeys].sort()).toEqual(expected.sort());
      }
    });
  });

  describe("the display family's composition", () => {
    const css = withoutCssComments(readRepositoryFile(COMPOSITION_MODULE_PATH));
    const rule = CLASS_SELECTOR.exec(css);
    const values = customPropertyValues(css, DISPLAY_VARIABLE);
    const entries = fontFamilyList(values[0]);

    it(`declares ${DISPLAY_VARIABLE} exactly once, in the composition module's one class`, () => {
      const properties = rule?.[2]
        ?.split(";")
        .filter((declaration) => declaration.trim())
        .map((declaration) => declaration.split(":", 1)[0]?.trim());

      expect(rule).not.toBeNull();
      expect(values).toHaveLength(1);
      expect(properties).toEqual([DISPLAY_VARIABLE]);
    });

    it(`composes ${DISPLAY_VARIABLE} from the display calls' variables in the ruled order`, () => {
      const expected = DISPLAY_COMPOSITION_ORDER.map((subset) => {
        const call = displayCalls.find(({ options }) => displayCallSubset(options.src) === subset);

        return `var(${call?.options.variable})`;
      });

      expect(values[0]?.split(",").map((entry) => entry.trim())).toEqual(expected);
    });

    it("ends the composition with the display call that keeps its fallback", () => {
      expect(fallbackCalls.map(({ options }) => `var(${options.variable})`)).toContain(
        entries.at(-1),
      );
    });

    it(`joins exactly the base variable class, the display variable classes and the composition class into ${FONT_VARIABLES_BINDING}`, () => {
      const composition = imports.filter(
        (entry) =>
          entry.module.startsWith(".") && repositoryPath(entry.module) === COMPOSITION_MODULE_PATH,
      );
      const members = joinedClassNames(loader, FONT_VARIABLES_BINDING);
      const expected = [
        ...[baseCall, ...displayCalls].map((call) => `${call?.binding}.${VARIABLE_CLASS}`),
        `${composition[0]?.defaultBinding}.${rule?.[1]}`,
      ];

      expect(composition).toHaveLength(1);
      expect(composition[0]?.defaultBinding).toBeDefined();
      expect(members?.map(({ object, property }) => `${object}.${property}`).sort()).toEqual(
        expected.sort(),
      );
    });
  });

  describe("the font stacks", () => {
    it.each(FONT_ROLES)(
      "starts the $role stack with $variable and names the $role family",
      ({ family, variable, stack }) => {
        expect(fontFamilyList(stack)).toEqual([`var(${variable})`, family, GENERIC_FONT_FAMILY]);
        expect(stack).toContain(`"${family}"`);
      },
    );

    it("names the base family without a CSS variable in the standalone stack", () => {
      expect(fontFamilyList(FONT_STACK_BASE_STANDALONE)).toEqual([
        FONT_FAMILY_BASE,
        GENERIC_FONT_FAMILY,
      ]);
      expect(FONT_STACK_BASE_STANDALONE).toContain(`"${FONT_FAMILY_BASE}"`);
    });
  });

  describe("Storybook's head", () => {
    const head = parseHtmlDocument(readRepositoryFile(STORYBOOK_HEAD_PATH));
    const style = styleTextWithoutComments(head);
    const requests = googleFontsStylesheets(linkHrefs(head), style);
    const stylesheets = requests.map((url) => new URL(url, STYLESHEET_URL_BASE));
    const families = stylesheets.flatMap((stylesheet) =>
      stylesheet.searchParams.getAll("family").map(parseGoogleFontsFamily),
    );

    it("uses the exact Google Fonts stylesheet request for the pairing", () => {
      const baseFamily = FONT_FAMILY_BASE.replaceAll(" ", "+");
      const displayFamily = FONT_FAMILY_DISPLAY.replaceAll(" ", "+");
      const query = [
        `family=${baseFamily}:wght@${BASE_WEIGHTS.join(";")}`,
        `family=${displayFamily}:wdth,wght@${DISPLAY_WIDTH},${STORYBOOK_WEIGHT_RANGE}`,
        `display=${FONT_DISPLAY_SWAP}`,
      ].join("&");

      expect(requests).toEqual([`https://fonts.googleapis.com/css2?${query}`]);
    });

    it("loads exactly the pairing's two families from Google Fonts", () => {
      expect(families.map((entry) => entry?.family).sort()).toEqual(
        FONT_ROLES.map(({ family }) => family).sort(),
      );
    });

    it.each(FONT_ROLES)(
      "asks Google Fonts for the $role family at exactly the role's axes",
      ({ family, googleFontsTuples }) => {
        expect(
          families.filter((entry) => entry?.family === family).map((entry) => entry?.tuples),
        ).toEqual([googleFontsTuples]);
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
