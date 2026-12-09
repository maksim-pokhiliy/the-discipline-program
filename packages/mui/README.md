# `@repo/mui`

Shared MUI 7 theme + provider plumbing for the apps. Owns the font pairing (loaded through `next/font/google`), the project's design tokens, and the `<NextProvider>` that wires emotion cache + theme + Next.js App Router compatibility.

## Public API

```ts
import {} from /* theme, provider, primitives */ "@repo/mui";
import {} from /* font helpers */ "@repo/mui/fonts";
import {} from /* font family names and stacks */ "@repo/mui/font-stacks";
```

The `/fonts` entry exports the next/font loaders of the body and display families so apps can preload the same pairing without duplicating the configuration. The `/font-stacks` entry holds the two family names and their CSS stacks for places outside the theme, such as the global error page.

## Layout

```
src/
  index.ts              Barrel — theme tokens + <NextProvider>
  fonts/index.ts        next/font loaders of the body and display families + CSS variable bindings
  fonts/font-stacks.ts  Family names + the CSS stacks built from them
  <theme files>         Palette, typography, component overrides
```

## Changing the font pairing

A pairing swap edits these three files, and no other source file names either family of the pairing:

- `src/fonts/index.ts` — the two `next/font/google` loaders (family, weights, subsets).
- `src/fonts/font-stacks.ts` — the two family names the stacks are built from.
- `apps/storybook/.storybook/preview-head.html` — the Google Fonts link and the two CSS variables.

The display line heights in `src/theme/typography.ts` come from the faces' metrics, so a new pairing may need them re-measured. Two rules hold whatever the pairing: no display variant goes below line height 1.1, and the page titles that clip stay at 1.2 (the `noWrap` titles of `PageHeader` and the admin header, and `PageHeader`'s editable title input).

`packages/ui/src/__tests__/font-swap-surface.test.ts` guards the swap. It takes the two family names from `src/fonts/font-stacks.ts` and checks that:

- the loader imports exactly the two families' loaders from `next/font/google`, calls each exactly once, binds them to `--font-base` and `--font-display`, loads each in the weights the test holds for its role, preloads exactly the `latin` and `cyrillic` subsets, sets `display: "swap"` and leaves preloading on;
- the two theme stacks start with their variable, name their family and end in `sans-serif`; the standalone stack starts with the base family, has no variable and ends in `sans-serif`;
- Storybook's head, parsed as an HTML document: the `href` of its `<link>` elements and the text of its `<style>` elements, with CSS comments set aside, hold Google Fonts stylesheet URLs (written with `https:`, `http:` or no scheme) that together ask for exactly the two families, each in its role's weights, and that each ask for `display=swap`; the same `<style>` text declares each of the two variables exactly once, bound to its family;
- among the working tree's source files (tracked, or untracked and not ignored by git, with the extensions the test lists, outside `initiatives/`), the three files above name both families and no other file names either. A family counts as named when its words appear in any case, joined by whitespace, `_`, `+` or `-`, and not run into a neighbouring ASCII letter.

The loader's `subsets` list chooses which font files are preloaded, not which characters are covered: `next/font` emits every subset Google serves for the family, and the browser loads the others on demand through each face's `unicode-range`.

## Conventions

- One theme. All apps consume the same palette + typography ramp; per-app overrides happen at the page level, not by forking the theme.

## Related ADRs

- [ADR 0006 — MUI as design system](../../docs/adr/0006-mui-as-design-system.md)
