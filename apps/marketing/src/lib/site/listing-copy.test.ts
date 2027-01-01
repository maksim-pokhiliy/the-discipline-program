import { describe, expect, it } from "vitest";

import {
  LISTING_FALLBACKS,
  resolveContactCopy,
  resolveListingLabels,
} from "@app/lib/site/listing-copy";

const { contact: CONTACT_FALLBACKS, ...GRID_FALLBACKS } = LISTING_FALLBACKS;

const inEnglish = (texts: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, { text, locale: "en" }]));

describe("resolveListingLabels", () => {
  it("gives the English label where the section has none or a blank one", () => {
    expect(
      resolveListingLabels({ freeLabel: "Безкоштовно", modalDismissLabel: "  " }, "uk"),
    ).toStrictEqual({
      ...inEnglish(GRID_FALLBACKS),
      freeLabel: { text: "Безкоштовно", locale: "uk" },
    });
  });
});

describe("resolveContactCopy", () => {
  it("gives the English words to a form that has none of its own", () => {
    expect(resolveContactCopy({}, "uk")).toStrictEqual(inEnglish(CONTACT_FALLBACKS));
  });

  it("takes each stored word from its own place, in the language of the form", () => {
    const form = {
      fieldLabels: { name: "Ім’я", contact: "Контакт", program: "Програма", message: "Текст" },
      sendAnotherLabel: "Ще раз",
      nameRequiredMessage: "Вкажи ім’я",
      messageRequiredMessage: "Напиши текст",
    };
    const { fieldLabels, ...words } = form;

    expect(resolveContactCopy(form, "uk")).toStrictEqual(
      Object.fromEntries(
        Object.entries({ ...fieldLabels, ...words }).map(([key, text]) => [
          key,
          { text, locale: "uk" },
        ]),
      ),
    );
  });
});
