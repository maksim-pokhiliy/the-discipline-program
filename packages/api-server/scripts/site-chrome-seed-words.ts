import { type CreateLocaleData } from "@repo/contracts/cms/locale";
import {
  PAGE_SECTIONS_MAP,
  PageSlug,
  SECTION_DEFAULTS,
  type SectionDefaults,
  type SectionSchemaKey,
} from "@repo/contracts/cms/pages";

export type SeedSection = Readonly<{
  pageSlug: PageSlug;
  section: SectionSchemaKey;
  english: Readonly<Record<string, string>>;
  ukrainian: Readonly<Record<string, string>>;
}>;

type EveryWordOf<TKey extends keyof SectionDefaults> = Record<keyof SectionDefaults[TKey], string>;

const SITE = PAGE_SECTIONS_MAP.site;

const GRID_LABELS = {
  english: {
    freeLabel: "Free",
    cardActionLabel: "Learn More",
    modalDismissLabel: "Close",
    modalActionLabel: "Get started",
  },
  ukrainian: {
    freeLabel: "Безкоштовно",
    cardActionLabel: "Детальніше",
    modalDismissLabel: "Закрити",
    modalActionLabel: "Почати",
  },
};

export const SEED_LANGUAGE: Readonly<CreateLocaleData> = { code: "uk", name: "Українська" };

export const SEED_SECTIONS: readonly SeedSection[] = [
  {
    pageSlug: PageSlug.SITE,
    section: SITE.navigation,
    english: {
      loadingLabel: SECTION_DEFAULTS[SITE.navigation].loadingLabel,
      skipToContentLabel: SECTION_DEFAULTS[SITE.navigation].skipToContentLabel,
    },
    ukrainian: {
      home: "Головна",
      storefront: "Програми",
      about: "Про нас",
      blog: "Блог",
      faq: "Часті питання",
      contact: "Контакти",
      offer: "Публічна оферта",
      navigationLabel: "Головне меню",
      openMenuLabel: "Відкрити меню",
      closeMenuLabel: "Закрити меню",
      languageSwitchLabel: "Змінити мову",
      loadingLabel: "Завантаження…",
      skipToContentLabel: "Перейти до вмісту",
    } satisfies EveryWordOf<"site:navigation">,
  },
  {
    pageSlug: PageSlug.SITE,
    section: SITE.footer,
    english: { originLabel: SECTION_DEFAULTS[SITE.footer].originLabel },
    ukrainian: {
      tagline: "Твоя дисципліна визначає твій успіх",
      subcopy: "Зміни свою форму завдяки дисципліні",
      rightsLabel: "Усі права захищено.",
      originLabel: "Створено в Україні.",
    } satisfies EveryWordOf<"site:footer">,
  },
  {
    pageSlug: PageSlug.SITE,
    section: SITE.leadForm,
    english: {},
    ukrainian: {
      title: "Почнімо",
      productPrefix: "Ти обираєш:",
      nameLabel: "Ім’я",
      contactLabel: "Контакт (телефон, Telegram, email)",
      messageLabel: "Повідомлення (необов’язково)",
      submitLabel: "Надіслати",
      sendingLabel: "Надсилаємо…",
      successTitle: "Заявку отримано",
      successMessage: "Дякуємо за інтерес. Ми зв’яжемося з тобою найближчим часом.",
      sendAnotherLabel: "Надіслати ще одну",
      errorMessage: "Щось пішло не так. Спробуй ще раз.",
      contactRequiredMessage: "Вкажи телефон, Telegram або інший контакт",
    } satisfies EveryWordOf<"site:leadForm">,
  },
  {
    pageSlug: PageSlug.SITE,
    section: SITE.errors,
    english: {},
    ukrainian: {
      notFoundTitle: "Сторінку не знайдено",
      errorGlyph: "Помилка",
      errorTitle: "Щось пішло не так",
      errorIdLabel: "Код помилки:",
      retryLabel: "Спробувати ще раз",
      homeLabel: "На головну",
    } satisfies EveryWordOf<"site:errors">,
  },
  {
    pageSlug: PageSlug.STOREFRONT,
    section: PAGE_SECTIONS_MAP.storefront.grid,
    ...GRID_LABELS,
  },
  {
    pageSlug: PageSlug.HOME,
    section: PAGE_SECTIONS_MAP.home.storefront,
    ...GRID_LABELS,
  },
  {
    pageSlug: PageSlug.CONTACT,
    section: PAGE_SECTIONS_MAP.contact.form,
    english: {
      nameRequiredMessage: "Name is required",
      messageRequiredMessage: "Message is required",
    },
    ukrainian: {
      nameRequiredMessage: "Вкажи ім’я",
      messageRequiredMessage: "Напиши повідомлення",
    },
  },
];
