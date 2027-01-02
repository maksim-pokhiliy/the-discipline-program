# `@repo/mui`

Shared MUI 7 theme and provider for the admin, platform and marketing apps. The package loads Inter for text through `next/font/google` and Science Gothic for headings through `next/font/local`, using the width-50 files in `src/fonts/science-gothic/`.

## Public API

| Entry point             | Use                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `@repo/mui`             | The shared `theme` and `NextProvider`, which sets up the App Router style cache, theme provider and CSS baseline.                           |
| `@repo/mui/fonts`       | `fontBase` is the Inter loader result. The three root layouts put `fontVariables` on `<body>` to define `--font-base` and `--font-display`. |
| `@repo/mui/font-stacks` | Family names and CSS stacks, including the standalone base stack for the global error page.                                                 |

## Layout

```text
src/
  index.ts                            Public theme and provider exports
  theme/                              Palette, typography and component overrides
  fonts/index.ts                      next/font calls and the fontVariables class list
  fonts/font-stacks.ts                Family names and CSS stacks
  fonts/font-display.module.css       Composes --font-display from the subset variables
  fonts/font-display.module.css.d.ts  Type declaration for the composition class
  fonts/science-gothic/               Five width-50 WOFF2 files and their licence
```

## The display family

The Science Gothic files have a fixed width of 50 and a variable weight axis from 100 to 900. The width is in the outlines, so a heading needs no `font-stretch`. The apps declare weights 600–800 for every display face. Requests outside that range select the nearest end.

Each subset has its own `next/font/local` call, `unicode-range`, preload flag and `--font-display-<subset>` variable. The apps preload `latin`, `cyrillic` and `cyrillic-ext`. They load `latin-ext` and `vietnamese` on demand. Inter uses the Google loader's `subsets` option to preload `latin` and `cyrillic`. Next emits all the subsets Google serves for Inter, so other characters can still load their face on demand.

The browser reads `--font-display` in the following order, set by `font-display.module.css`.

```text
cyrillic → cyrillic-ext → latin-ext → vietnamese → latin
```

Keep `cyrillic-ext` ahead of `latin-ext` so the hryvnia sign (₴, U+20B4) comes from a preloaded file. Putting `latin-ext` ahead of `vietnamese` matches Google's precedence where their ranges overlap. Keep `latin` last because its variable also contains the sole display fallback, Arial adjusted to match the Latin file's metrics. Putting it earlier would let Arial take glyphs covered by a later web face.

The `latin` and `latin-ext` ranges both include ı (U+0131), Œ (U+0152), œ (U+0153), † (U+2020) and the combining marks U+0304, U+0308 and U+0329. Any of these characters can trigger a `latin-ext` download because that face comes first. Its file supplies the dagger and the three combining marks. It lacks glyphs for ı, Œ and œ, so the browser takes those from the preloaded `latin` file.

In the apps the variables select the web families that Next generates for each call. The quoted `"Science Gothic"` in the display stack matches Storybook's Google Fonts faces or a locally installed copy. Storybook binds `--font-display` directly to that name.

### Refreshing the width-50 files

On 2026-12-16 Google Fonts served the five subset files for this request with the macOS Chrome 104 user agent used by next/font. Repeat the request to obtain a fresh cut.

```sh
curl --fail --location \
  --user-agent 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.0.0 Safari/537.36' \
  'https://fonts.googleapis.com/css2?family=Science+Gothic:wdth,wght@50,100..900&display=swap'
```

For each labelled subset in the response, save the WOFF2 from its `src` URL as `src/fonts/science-gothic/science-gothic-wdth50-<subset>.woff2`. Copy that face's `unicode-range` verbatim into the matching local loader call. Keep the upstream `OFL.txt` beside the files. When refreshing the cut, update `DISPLAY_SHA256` in the swap guard with the SHA-256 digests of the replacement WOFF2 files and licence. Stage any new asset or licence before running the guard. The repository's `.gitattributes` switches line-ending conversion off for this directory, so the licence keeps its pinned bytes on a checkout with `core.autocrlf=true`; a display family kept in another directory needs its own line there. A checkout that already held a converted copy keeps it after pulling the attribute, since Git does not rewrite an unchanged file: delete `OFL.txt` there and check it out again. The font uses the SIL Open Font License 1.1 with no reserved font name. [Upstream licence](https://github.com/google/fonts/blob/main/ofl/sciencegothic/OFL.txt)

Run the swap guard and build the marketing app from the repository root.

```sh
pnpm exec vitest run --project ui packages/ui/src/__tests__/font-swap-surface.test.ts
pnpm --filter marketing build
```

For the build proof, compare each emitted display file in `apps/marketing/.next/static/media/` with its committed counterpart by SHA-256 and its emitted CSS range with the saved Google range by code point. Follow the seven body classes in `server/app/_not-found.html` to the generated variables in `static/chunks/`. Check the five preloads per route in `server/next-font-manifest.json`. Those paths are relative to `apps/marketing/.next/`.

## Changing the font pairing

Update `src/fonts/index.ts`, `src/fonts/font-stacks.ts` and `apps/storybook/.storybook/preview-head.html` together. For a locally loaded display family, replace the assets and licence in its directory under `src/fonts/`. If its subsets change, update `src/fonts/font-display.module.css` and the guard expectations too.

Re-measure display line heights with the replacement faces. In `src/theme/typography.ts`, `hero` uses 1.1, `h1`–`h3` use 1.15 and `h4`–`h6` use 1.2. With the present faces these values keep at least one blank pixel row between two lines of Ukrainian capitals, a descender of Ц, Щ or Д above the marks of Ї or Й, at device pixel ratios 1, 1.25, 1.5 and 2. The clipped titles use 1.3 to leave room for accents. This applies to the `noWrap` titles of `PageHeader` and the admin header, and to the editable title input in `PageHeader`.

The swap guard takes its family names from `font-stacks.ts` and checks the following contracts. [Guard source](../ui/src/__tests__/font-swap-surface.test.ts)

- **Base loader.** The Google import names only Inter. Its single call initializes a module-level `const` with exactly `subsets: ["latin", "cyrillic"]`, `display: "swap"` and `variable: "--font-base"`.
- **Display loader.** Each subset has one module-level `const` initialized by the default local loader. Its relative path must resolve to a WOFF2 under the fonts directory. The guard checks that Git tracks the five WOFF2 files and their adjacent `OFL.txt`, and compares their bytes with the SHA-256 digest pinned for each subset and for the licence. It checks the subset variable names, the complete loader variable set, weights `600 800`, `display: "swap"` and the three preloaded subsets. Each call requires exactly `src`, `weight`, `display`, `preload`, `variable` and `declarations`, with `adjustFontFallback: false` as the only optional setting. Only the Latin call omits it and keeps the adjusted fallback. Each call's only custom descriptor is a nonempty `unicode-range`. The build proof compares the actual ranges.
- **Composition.** The CSS module contains one class with one declaration. Its `--font-display` value lists the five subset variables in the order above, with the fallback-bearing variable last. The exported `fontVariables` joins the base variable class, the five local variable classes and the imported composition class with single spaces. The guard requires exactly those seven classes in any order.
- **Stacks.** Each theme stack has exactly three entries in order: its variable, its quoted family and `sans-serif`. The standalone stack contains exactly the quoted base family followed by `sans-serif`.
- **Storybook.** The guard reads link targets and style text in the parsed head, excluding CSS comments. It expects one Google Fonts stylesheet URL matching `https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Science+Gothic:wdth,wght@50,600..800&display=swap` exactly, including the query parameter and axis order. The style text must contain exactly one declaration of each role variable with its family name.
- **Family names in source.** Both names must appear in each of the three swap files above. No other scanned source file may name either family. The scan covers tracked files and untracked, non-ignored files of the listed extensions outside `initiatives/`. It matches case-insensitively, allows a single whitespace character, underscore, plus or hyphen between words, and requires each end to be clear of adjoining ASCII letters.

## Conventions

All apps share one palette and typography ramp. Apply per-app overrides at the page level.

## Related ADRs

- [ADR 0006 — MUI as design system](../../docs/adr/0006-mui-as-design-system.md)
