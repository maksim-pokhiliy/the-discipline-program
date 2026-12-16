export type GoogleFontsAxisTuple = Readonly<Record<string, string>>;

export type GoogleFontsFamily = {
  readonly family: string;
  readonly tuples: readonly GoogleFontsAxisTuple[];
};

const parseAxisTuple = (
  tags: readonly string[],
  source: string,
): GoogleFontsAxisTuple | undefined => {
  const values = source.split(",");

  if (values.length !== tags.length) {
    return undefined;
  }

  const entries = new Map<string, string>();

  for (const [index, tag] of tags.entries()) {
    const value = values[index];

    if (!tag || !value || entries.has(tag)) {
      return undefined;
    }

    entries.set(tag, value);
  }

  return Object.fromEntries(entries);
};

export const parseGoogleFontsFamily = (parameter: string): GoogleFontsFamily | undefined => {
  const colon = parameter.indexOf(":");
  const family = colon === -1 ? parameter : parameter.slice(0, colon);

  if (!family) {
    return undefined;
  }

  if (colon === -1) {
    return { family, tuples: [] };
  }

  const spec = parameter.slice(colon + 1);
  const at = spec.indexOf("@");

  if (at === -1) {
    return undefined;
  }

  const tags = spec.slice(0, at).split(",");
  const tuples: GoogleFontsAxisTuple[] = [];

  for (const source of spec.slice(at + 1).split(";")) {
    const tuple = parseAxisTuple(tags, source);

    if (!tuple) {
      return undefined;
    }

    tuples.push(tuple);
  }

  return { family, tuples };
};
