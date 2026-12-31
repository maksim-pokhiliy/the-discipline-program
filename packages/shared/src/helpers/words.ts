export type NamesIn<S extends string> = S extends `${string}{${infer P}}${infer R}`
  ? P | NamesIn<R>
  : never;

type InAnyOrder<P extends string, All extends string = P> = [All] extends [never]
  ? ""
  : P extends string
    ? `{${P}}${string}${InAnyOrder<Exclude<All, P>>}`
    : never;

export type Text<P extends string = never> = [P] extends [never]
  ? string
  : `${string}${InAnyOrder<P>}`;

export type Counted<P extends string = never> = { readonly other: Text<P> } & {
  readonly [K in Exclude<Intl.LDMLPluralRule, "other">]?: Text<P>;
};

export type WordsLike<T> = T extends string
  ? Text<NamesIn<T>>
  : T extends { readonly other: infer O extends string }
    ? Counted<NamesIn<O>>
    : { readonly [K in keyof T]: WordsLike<T[K]> };

type Places<P extends string> = [P] extends [never]
  ? Readonly<Record<string, never>>
  : Readonly<Record<P, string>>;

type PlacesOf<S extends string> = string extends S
  ? Readonly<Record<string, string>>
  : Places<NamesIn<S>>;

type OtherPlacesOf<P extends string> = [P] extends [never]
  ? [places?: Places<P>]
  : [places: Places<P>];

const PLACE = /\{(\w+)\}/g;

const fillPlaces = (text: string, places: Readonly<Record<string, string>>): string => {
  const values = new Map(Object.entries(places));

  return text.replace(PLACE, (place: string, name: string) => values.get(name) ?? place);
};

export const fillWords = <S extends string>(text: S, places: PlacesOf<S>): string =>
  fillPlaces(text, places);

export const fillCounted = <F extends Counted>(
  forms: F,
  count: number,
  tag: string,
  ...[places]: OtherPlacesOf<Exclude<NamesIn<F["other"]>, "count">>
): string => {
  const form = forms[new Intl.PluralRules(tag).select(count)] ?? forms.other;

  return fillPlaces(form, { ...places, count: String(count) });
};
