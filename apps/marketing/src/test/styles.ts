type Declaration = { value: string; weight: number };

const ID = /#[\w-]+/g;
const CLASS_ATTRIBUTE_OR_STATE = /\.[\w-]+|\[[^\]]*\]|(?<!:):[\w-]+/g;
const TAG = /(?<![\w-])[a-z][\w-]*/g;
const ID_WEIGHT = 10_000;
const CLASS_WEIGHT = 100;

const countOf = (pattern: RegExp, selector: string): number => selector.match(pattern)?.length ?? 0;

const weightOf = (selector: string): number => {
  const withoutClasses = selector.replace(CLASS_ATTRIBUTE_OR_STATE, "");

  return (
    countOf(ID, withoutClasses) * ID_WEIGHT +
    countOf(CLASS_ATTRIBUTE_OR_STATE, selector) * CLASS_WEIGHT +
    countOf(TAG, withoutClasses.replace(ID, ""))
  );
};

const isMatching = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
};

const declarationsIn = (rules: CSSRuleList, element: Element, property: string): Declaration[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSMediaRule) {
      return window.matchMedia(rule.media.mediaText).matches
        ? declarationsIn(rule.cssRules, element, property)
        : [];
    }

    const value = rule instanceof CSSStyleRule ? rule.style.getPropertyValue(property) : "";

    if (!(rule instanceof CSSStyleRule) || value === "") {
      return [];
    }

    return rule.selectorText
      .split(",")
      .map((selector) => selector.trim())
      .filter((selector) => isMatching(element, selector))
      .map((selector) => ({ value, weight: weightOf(selector) }));
  });

export const styleOf = (element: Element, property: string): string | undefined =>
  [...document.styleSheets]
    .flatMap((sheet) => declarationsIn(sheet.cssRules, element, property))
    .sort((one, other) => one.weight - other.weight)
    .at(-1)?.value;

export const inheritedStyleOf = (element: Element, property: string): string | undefined => {
  const own = styleOf(element, property);

  return own === undefined && element.parentElement !== null
    ? inheritedStyleOf(element.parentElement, property)
    : own;
};
