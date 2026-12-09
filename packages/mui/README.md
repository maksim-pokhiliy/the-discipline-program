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

A pairing swap edits these three files and nothing else:

- `src/fonts/index.ts` — the two `next/font/google` loaders (family, weights, subsets).
- `src/fonts/font-stacks.ts` — the two family names the stacks are built from.
- `apps/storybook/.storybook/preview-head.html` — the Google Fonts link and the two CSS variables.

`packages/ui/src/__tests__/font-swap-surface.test.ts` guards the swap: it fails until the three files agree (families, weights, preloaded subsets) and while any other tracked source file names either family.

The loader's `subsets` list chooses which font files are preloaded, not which characters are covered: `next/font` emits every subset Google serves for the family, and the browser loads the others on demand through each face's `unicode-range`.

## Conventions

- One theme. All apps consume the same palette + typography ramp; per-app overrides happen at the page level, not by forking the theme.

## Related ADRs

- [ADR 0006 — MUI as design system](../../docs/adr/0006-mui-as-design-system.md)
