const MIN_WIDTH = /\(min-width:\s*(\d+(?:\.\d+)?)px\)/;

const isStyleRule = (rule: CSSRule): rule is CSSStyleRule => "selectorText" in rule;

const isMediaRule = (rule: CSSRule): rule is CSSMediaRule => "media" in rule && "cssRules" in rule;

const minWidthOf = (rule: CSSMediaRule): number | null => {
  const match = MIN_WIDTH.exec(rule.media.mediaText);

  return match === null ? null : Number(match[1]);
};

const displaysOf = (rules: CSSRuleList, element: Element, width: number): string[] =>
  Array.from(rules).flatMap((rule) => {
    if (isMediaRule(rule)) {
      const minWidth = minWidthOf(rule);

      return minWidth !== null && minWidth <= width
        ? displaysOf(rule.cssRules, element, width)
        : [];
    }

    if (!isStyleRule(rule) || rule.selectorText.includes("::")) {
      return [];
    }

    const display = rule.style.getPropertyValue("display");

    return display !== "" && element.matches(rule.selectorText) ? [display] : [];
  });

const displayAtWidth = (element: Element, width: number): string | undefined =>
  Array.from(document.styleSheets)
    .flatMap((sheet) => displaysOf(sheet.cssRules, element, width))
    .at(-1);

export const isDisplayedAtWidth = (element: Element, width: number): boolean => {
  for (let node: Element | null = element; node !== null; node = node.parentElement) {
    if (displayAtWidth(node, width) === "none") {
      return false;
    }
  }

  return true;
};
