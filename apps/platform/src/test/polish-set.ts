import { en } from "@app/lib/words/en";
import { type PageSet } from "@app/lib/words/words.types";

export const pl: PageSet = {
  name: "Polski",
  tag: "pl-PL",
  words: {
    ...en.words,
    frame: {
      title: "The Discipline Program",
      description: "Platforma treningowa",
      notifications: "Powiadomienia",
      changeLanguage: "Zmień język",
    },
    login: {
      ...en.words.login,
      tagline: "Twoja dyscyplina decyduje o sukcesie.",
      passwordTooShort: {
        one: "Hasło musi mieć co najmniej {count} znak",
        few: "Hasło musi mieć co najmniej {count} znaki",
        many: "Hasło musi mieć co najmniej {count} znaków",
        other: "Hasło musi mieć co najmniej {count} znaku",
      },
    },
    invite: { ...en.words.invite, line: "Ustaw hasło, aby aktywować konto." },
    letterAgain: { ...en.words.letterAgain, line: "Mógł wygasnąć." },
    inviteInvalid: { ...en.words.inviteInvalid, line: "Zaproszenie mogło wygasnąć." },
    forgotPassword: { ...en.words.forgotPassword, line: "Podaj adres, a wyślemy link." },
    resetPassword: { ...en.words.resetPassword, line: "Wybierz nowe hasło." },
    resetInvalid: { ...en.words.resetInvalid, line: "Link mógł już zostać użyty." },
  },
};
