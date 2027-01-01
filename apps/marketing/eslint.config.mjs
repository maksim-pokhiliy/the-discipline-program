import { nextJsConfig } from "@repo/eslint-config/next";

const INTERNAL_HREF_MESSAGE =
  "Give the address to SiteLink or to useSite().href, so that it keeps the visitor's language.";

const NEXT_LINK = {
  name: "next/link",
  message: "Use SiteLink from @app/lib/site: it keeps the visitor's language.",
};

const NEXT_NAVIGATION = {
  name: "next/navigation",
  importNames: ["useRouter", "redirect", "permanentRedirect"],
  message: "An address built here would lose the visitor's language: use SiteLink.",
};

export default [
  ...nextJsConfig,
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/site/site-link.tsx", "src/lib/hooks/use-product-modal.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [NEXT_LINK, NEXT_NAVIGATION] }] },
  },
  {
    files: ["src/lib/site/site-link.tsx"],
    rules: { "no-restricted-imports": ["error", { paths: [NEXT_NAVIGATION] }] },
  },
  {
    files: ["src/lib/hooks/use-product-modal.ts"],
    rules: { "no-restricted-imports": ["error", { paths: [NEXT_LINK] }] },
  },
  {
    files: ["src/**/*.tsx"],
    ignores: ["src/**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='href'] > Literal[value=/^\\u002F/]",
          message: INTERNAL_HREF_MESSAGE,
        },
        {
          selector:
            "JSXAttribute[name.name='href'] > JSXExpressionContainer > Literal[value=/^\\u002F/]",
          message: INTERNAL_HREF_MESSAGE,
        },
      ],
    },
  },
  {
    files: ["src/lib/components/layout/site-shell.tsx"],
    rules: { "@next/next/no-head-element": "off" },
  },
];
