import { describe, expect, it } from "vitest";

import {
  joinedClassNames,
  moduleImports,
  nextFontCalls,
  nextFontDeclarations,
} from "./next-font-calls";

const GOOGLE = "next/font/google";
const LOCAL = "next/font/local";
const CSS = "./acme.module.css";
const googleImport = 'import { Acme_Grotesk } from "next/font/google";';
const localImport = 'import acmeLocal from "next/font/local";';
const withLocal = (body: string): string => [localImport, body].join("\n");
const localCall = (options: string) => nextFontCalls(withLocal(`acmeLocal(${options});`))[0];
const declarationsFrom = (options: string) => {
  const call = localCall(options);

  expect(call).toBeDefined();

  return call && nextFontDeclarations(call);
};

describe("moduleImports", () => {
  it("reads the default, namespace and named bindings of each import, in source order", () => {
    const imports = [localImport, 'import * as acmeStyles from "./acme.module.css";', googleImport];

    expect(moduleImports(imports.join("\n"))).toStrictEqual([
      { module: LOCAL, defaultBinding: "acmeLocal", namespaceBinding: undefined, namedImports: [] },
      { module: CSS, defaultBinding: undefined, namespaceBinding: "acmeStyles", namedImports: [] },
      {
        module: GOOGLE,
        defaultBinding: undefined,
        namespaceBinding: undefined,
        namedImports: [{ imported: "Acme_Grotesk", local: "Acme_Grotesk" }],
      },
    ]);
  });

  it("reads the imported and the local name of an aliased named import", () => {
    const imports = moduleImports('import { Acme_Grotesk as acmeText } from "next/font/google";');

    expect(imports[0]?.namedImports).toEqual([{ imported: "Acme_Grotesk", local: "acmeText" }]);
  });

  it("reads an import with no binding", () => {
    expect(moduleImports('import "./acme.module.css";')).toStrictEqual([
      { module: CSS, defaultBinding: undefined, namespaceBinding: undefined, namedImports: [] },
    ]);
  });
});

describe("nextFontCalls", () => {
  it("finds each call of a loader imported from next/font, with the const it initializes, in source order", () => {
    const source = [
      googleImport,
      localImport,
      "export const acmeText = Acme_Grotesk({});",
      "const acmeLatin = acmeLocal({});",
    ].join("\n");

    expect(nextFontCalls(source)).toStrictEqual([
      {
        module: GOOGLE,
        imported: "Acme_Grotesk",
        binding: "acmeText",
        isModuleConst: true,
        optionKeys: [],
        options: {},
      },
      {
        module: LOCAL,
        imported: "default",
        binding: "acmeLatin",
        isModuleConst: true,
        optionKeys: [],
        options: {},
      },
    ]);
  });

  it("names an aliased loader by its imported name and a default loader default", () => {
    const source = withLocal(
      'import { Acme_Grotesk as acmeText } from "next/font/google"; acmeText(); acmeLocal();',
    );

    expect(nextFontCalls(source).map(({ imported }) => imported)).toEqual([
      "Acme_Grotesk",
      "default",
    ]);
  });

  it("ignores calls of functions not imported from next/font", () => {
    const source = withLocal(
      'import acmeStyles from "./acme.module.css"; acmeStyles(); function nested(acmeLocal) { acmeLocal(); }',
    );

    expect(nextFontCalls(source)).toEqual([]);
  });

  it("ignores loader initializers with type-only import clauses or specifiers", () => {
    const source = [
      `import type acmeLocal from "${LOCAL}";`,
      `import { type Acme_Grotesk } from "${GOOGLE}";`,
      "const localFace = acmeLocal({});",
      "const googleFace = Acme_Grotesk({});",
    ].join("\n");

    expect(nextFontCalls(source)).toEqual([]);
  });

  it("reports a call outside a variable initializer with no binding", () => {
    expect(nextFontCalls(withLocal("function nested() { return acmeLocal(); }"))).toStrictEqual([
      {
        module: LOCAL,
        imported: "default",
        binding: undefined,
        isModuleConst: false,
        optionKeys: [],
        options: {},
      },
    ]);
  });

  it.each([
    "let face = acmeLocal({});",
    "var face = acmeLocal({});",
    "function nested() { const face = acmeLocal({}); }",
    "{ const face = acmeLocal({}); }",
    "for (const face = acmeLocal({});;) {}",
    "await using face = acmeLocal({});",
  ])("preserves the binding when %s does not declare a module-level const", (source) => {
    expect(nextFontCalls(withLocal(source))[0]).toMatchObject({
      binding: "face",
      isModuleConst: false,
    });
  });

  it("lists every option key in source order, a spread included", () => {
    expect(
      localCall('{ ...defaults, preload, "variable": "value", 7: true, [name]: 1 }')?.optionKeys,
    ).toEqual(["...defaults", "preload", "variable", "7", "[name]"]);
  });

  it("reads string, number, boolean, array and nested object options as literals", () => {
    expect(
      localCall(
        '{ "src": `acme`, weight: 700, preload: true, fallback: false, faces: [{ prop: "value" }] }',
      )?.options,
    ).toEqual({
      src: "acme",
      weight: 700,
      preload: true,
      fallback: false,
      faces: [{ prop: "value" }],
    });
  });

  it("leaves a non-literal option out of the options and keeps its key", () => {
    const call = localCall(
      "{ src: path, variable: `prefix-${name}`, subsets: [name], nested: { value: path } }",
    );

    expect(call?.optionKeys).toEqual(["src", "variable", "subsets", "nested"]);
    expect(call?.options).toEqual({});
  });

  it("reads a string option holding braces, parentheses and commas whole", () => {
    expect(localCall('{ src: "acme{a,b}(c)" }')?.options.src).toBe("acme{a,b}(c)");
  });
});

describe("nextFontDeclarations", () => {
  it("reads each declaration as its prop and value", () => {
    expect(
      declarationsFrom(
        '{ declarations: [{ prop: "first", value: "a" }, { prop: "second", value: "b" }] }',
      ),
    ).toEqual([
      { prop: "first", value: "a" },
      { prop: "second", value: "b" },
    ]);
  });

  it("reads no declaration when the option is absent", () => {
    expect(declarationsFrom("{}")).toEqual([]);
  });

  it("rejects declarations that are not objects of a string prop and a string value", () => {
    for (const declarations of [
      '"first"',
      '["first"]',
      '[{ prop: 1, value: "a" }]',
      '[{ prop: "first" }]',
      '[{ prop: "first", value: 1 }]',
      '[{ prop: "first", value: "a", extra: true }]',
      "someDeclarations",
    ]) {
      expect(declarationsFrom(`{ declarations: ${declarations} }`), declarations).toBeUndefined();
    }
  });
});

describe("joinedClassNames", () => {
  const fromInitializer = (initializer: string) =>
    joinedClassNames(`export const classes = ${initializer};`, "classes");

  it("reads the members a template joins with single spaces", () => {
    expect(fromInitializer("`${acmeText.variable} ${acmeLatin.className}`")).toEqual([
      { object: "acmeText", property: "variable" },
      { object: "acmeLatin", property: "className" },
    ]);
  });

  it("reads the named export even when a nested declaration with that name precedes it", () => {
    const shadow = "function nested() { const classes = `${other.variable}`; }";
    const exported = "const selected = `${acmeText.variable}`; export { selected as classes };";

    expect(joinedClassNames([shadow, exported].join("\n"), "classes")).toEqual([
      { object: "acmeText", property: "variable" },
    ]);
    expect(
      joinedClassNames([shadow, 'export const classes = "";'].join("\n"), "classes"),
    ).toBeUndefined();
  });

  it.each([
    "const classes = `${acmeText.variable}`;",
    "const classes = `${acmeText.variable}`; export type { classes };",
    "namespace nested { export const classes = `${acmeText.variable}`; }",
  ])("requires a top-level value export in %s", (source) => {
    expect(joinedClassNames(source, "classes")).toBeUndefined();
  });

  it("rejects a template with anything but single spaces between its members", () => {
    for (const template of [
      "`${acmeText.variable}  ${acmeLatin.variable}`",
      "`leading ${acmeText.variable}`",
      "`${acmeText.variable} trailing`",
    ]) {
      expect(fromInitializer(template), template).toBeUndefined();
    }
  });

  it("rejects a binding that is not such a template", () => {
    for (const initializer of [
      '"classes"',
      '[acmeText.variable].join(" ")',
      "`${acmeText}`",
      "`${acmeText?.variable}`",
    ]) {
      expect(fromInitializer(initializer), initializer).toBeUndefined();
    }
    expect(joinedClassNames("const another = `${acmeText.variable}`;", "classes")).toBeUndefined();
  });
});
