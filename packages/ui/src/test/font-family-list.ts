const QUOTED_FAMILY = /^(["'])(.*)\1$/;

export const fontFamilyList = (fontFamily: string | undefined): readonly string[] =>
  (fontFamily ?? "")
    .split(",")
    .map((family) => family.trim().replace(QUOTED_FAMILY, "$2"))
    .filter((family) => family !== "");
