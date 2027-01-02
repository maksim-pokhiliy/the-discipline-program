import { DEFAULT_LOCALE_CODE, type PublicLocale } from "@repo/contracts/cms/locale";
import { SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import { type LocalizedText, type SiteChrome, type SiteData } from "@app/lib/site";

export const UK = "uk";

export const ENGLISH_LANGUAGE: PublicLocale = { code: DEFAULT_LOCALE_CODE, name: "English" };
export const UKRAINIAN_LANGUAGE: PublicLocale = { code: UK, name: "Українська" };

export const inEnglish = (text: string): LocalizedText => ({ text, locale: DEFAULT_LOCALE_CODE });
export const inUkrainian = (text: string): LocalizedText => ({ text, locale: UK });

export const ENGLISH_CHROME: SiteChrome = {
  navigation: {
    locale: DEFAULT_LOCALE_CODE,
    words: {
      home: inEnglish(SECTION_DEFAULTS["site:navigation"].home),
      storefront: inEnglish(SECTION_DEFAULTS["site:navigation"].storefront),
      about: inEnglish(SECTION_DEFAULTS["site:navigation"].about),
      blog: inEnglish(SECTION_DEFAULTS["site:navigation"].blog),
      faq: inEnglish(SECTION_DEFAULTS["site:navigation"].faq),
      contact: inEnglish(SECTION_DEFAULTS["site:navigation"].contact),
      offer: inEnglish(SECTION_DEFAULTS["site:navigation"].offer),
      navigationLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].navigationLabel),
      openMenuLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].openMenuLabel),
      closeMenuLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].closeMenuLabel),
      languageSwitchLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].languageSwitchLabel),
      loadingLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].loadingLabel),
      skipToContentLabel: inEnglish(SECTION_DEFAULTS["site:navigation"].skipToContentLabel),
    },
  },
  footer: {
    locale: DEFAULT_LOCALE_CODE,
    words: {
      tagline: inEnglish(SECTION_DEFAULTS["site:footer"].tagline),
      subcopy: inEnglish(SECTION_DEFAULTS["site:footer"].subcopy),
      rightsLabel: inEnglish(SECTION_DEFAULTS["site:footer"].rightsLabel),
      originLabel: inEnglish(SECTION_DEFAULTS["site:footer"].originLabel),
    },
  },
  leadForm: {
    locale: DEFAULT_LOCALE_CODE,
    words: {
      title: inEnglish(SECTION_DEFAULTS["site:leadForm"].title),
      productPrefix: inEnglish(SECTION_DEFAULTS["site:leadForm"].productPrefix),
      nameLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].nameLabel),
      contactLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].contactLabel),
      messageLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].messageLabel),
      submitLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].submitLabel),
      sendingLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].sendingLabel),
      successTitle: inEnglish(SECTION_DEFAULTS["site:leadForm"].successTitle),
      successMessage: inEnglish(SECTION_DEFAULTS["site:leadForm"].successMessage),
      sendAnotherLabel: inEnglish(SECTION_DEFAULTS["site:leadForm"].sendAnotherLabel),
      errorMessage: inEnglish(SECTION_DEFAULTS["site:leadForm"].errorMessage),
      contactRequiredMessage: inEnglish(SECTION_DEFAULTS["site:leadForm"].contactRequiredMessage),
    },
  },
  errors: {
    locale: DEFAULT_LOCALE_CODE,
    words: {
      notFoundTitle: inEnglish(SECTION_DEFAULTS["site:errors"].notFoundTitle),
      errorGlyph: inEnglish(SECTION_DEFAULTS["site:errors"].errorGlyph),
      errorTitle: inEnglish(SECTION_DEFAULTS["site:errors"].errorTitle),
      errorIdLabel: inEnglish(SECTION_DEFAULTS["site:errors"].errorIdLabel),
      retryLabel: inEnglish(SECTION_DEFAULTS["site:errors"].retryLabel),
      homeLabel: inEnglish(SECTION_DEFAULTS["site:errors"].homeLabel),
    },
  },
};

export const UKRAINIAN_CHROME: SiteChrome = {
  navigation: {
    locale: UK,
    words: {
      home: inUkrainian("Домівка"),
      storefront: inUkrainian("Програми"),
      about: inUkrainian("Про тренера"),
      blog: inUkrainian("Дописи"),
      faq: inUkrainian("Питання"),
      contact: inUkrainian("Зв’язок"),
      offer: inUkrainian("Оферта"),
      navigationLabel: inUkrainian("Меню сайту"),
      openMenuLabel: inUkrainian("Відкрити меню"),
      closeMenuLabel: inUkrainian("Закрити меню"),
      languageSwitchLabel: inUkrainian("Змінити мову"),
      loadingLabel: inUkrainian("Завантаження…"),
      skipToContentLabel: inUkrainian("Перейти до вмісту"),
    },
  },
  footer: {
    locale: UK,
    words: {
      tagline: inUkrainian("Гасло сайту"),
      subcopy: inUkrainian("Підпис сайту"),
      rightsLabel: inUkrainian("Права захищено."),
      originLabel: inUkrainian("Зроблено в Україні."),
    },
  },
  leadForm: {
    locale: UK,
    words: {
      title: inUkrainian("Заявка"),
      productPrefix: inUkrainian("Твій вибір:"),
      nameLabel: inUkrainian("Ім’я"),
      contactLabel: inUkrainian("Контакт"),
      messageLabel: inUkrainian("Повідомлення"),
      submitLabel: inUkrainian("Надіслати"),
      sendingLabel: inUkrainian("Надсилаємо…"),
      successTitle: inUkrainian("Отримано"),
      successMessage: inUkrainian("Дякуємо за заявку."),
      sendAnotherLabel: inUkrainian("Ще одна"),
      errorMessage: inUkrainian("Не вдалося надіслати."),
      contactRequiredMessage: inUkrainian("Вкажи контакт"),
    },
  },
  errors: {
    locale: UK,
    words: {
      notFoundTitle: inUkrainian("Сторінки немає"),
      errorGlyph: inUkrainian("Помилка"),
      errorTitle: inUkrainian("Щось зламалося"),
      errorIdLabel: inUkrainian("Код:"),
      retryLabel: inUkrainian("Ще раз"),
      homeLabel: inUkrainian("На головну"),
    },
  },
};

export const ENGLISH_SITE: SiteData = {
  locale: DEFAULT_LOCALE_CODE,
  languages: [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE],
  chrome: ENGLISH_CHROME,
};

export const UKRAINIAN_SITE: SiteData = {
  locale: UK,
  languages: [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE],
  chrome: UKRAINIAN_CHROME,
};

export const UKRAINIAN_SITE_IN_ENGLISH_WORDS: SiteData = {
  ...UKRAINIAN_SITE,
  chrome: ENGLISH_CHROME,
};
