import { config } from "@repo/eslint-config/base";

const EAGER_BARREL = "/infrastructure.(payment|storage|legacy-mobile)$/";
const INLINE_TYPE = 'ImportSpecifier[importKind="type"]';
const VALUE =
  'ImportSpecifier[importKind="value"], ImportDefaultSpecifier, ImportNamespaceSpecifier';

export default [
  ...config,
  {
    files: ["src/**/*.test.ts", "src/test/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `ImportDeclaration[source.value=${EAGER_BARREL}]:has(${INLINE_TYPE}):not(:has(${VALUE}))`,
          message:
            "This import loads the barrel at run time, and the barrel reads its environment variables. Write `import type { … }`.",
        },
      ],
    },
  },
];
