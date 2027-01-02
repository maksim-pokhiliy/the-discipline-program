import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type AboutPageData,
  type ContactPageData,
  type FaqPageData,
  type HomePageData,
  type StorefrontProgramsPageData,
} from "@repo/contracts/cms/pages";
import { type ServedProduct } from "@repo/contracts/cms/product";

import { UK } from "./site.fixtures";

const FIXED_DATE = new Date("2026-05-04T10:00:00.000Z");
const HERO_IMAGE = "/images/pages/home/hero.png";

export const subtitleOf = (title: string): string => `${title}: підзаголовок`;

const heroOf = (title: string) => ({
  title,
  subtitle: subtitleOf(title),
  buttonText: `${title}: кнопка`,
  buttonHref: "/storefront",
  backgroundImage: HERO_IMAGE,
});

const ctaOf = (title: string) => ({
  title,
  subtitle: subtitleOf(title),
  buttonText: `${title}: кнопка`,
  buttonHref: "/contact",
});

export const buildProduct = (overrides: Partial<ServedProduct> = {}): ServedProduct => ({
  id: "ckproduct000000000000001",
  slug: "strength",
  title: "Сила",
  description: "Програма на силу",
  features: ["Чотири дні на тиждень"],
  imageUrl: null,
  isFeatured: false,
  isActive: true,
  prices: [],
  createdAt: FIXED_DATE,
  updatedAt: FIXED_DATE,
  servedLocale: UK,
  ...overrides,
});

export const ENGLISH_PRODUCT = buildProduct({
  id: "ckproduct000000000000002",
  slug: "endurance",
  title: "Endurance",
  description: "A program for endurance",
  features: ["Three days a week"],
  servedLocale: DEFAULT_LOCALE_CODE,
});

export const GRID_WORDS = {
  freeLabel: "Безкоштовно",
  cardActionLabel: "Докладніше",
  modalDismissLabel: "Закрити вікно",
  modalActionLabel: "Почати",
};

export const buildHomePage = (servedLocale: LocaleCode): HomePageData => ({
  hero: heroOf("Вітання"),
  whyChoose: {
    title: "Чому ми",
    subtitle: subtitleOf("Чому ми"),
    features: [{ id: "a", title: "Порядок", description: "Щодня", iconName: "Bolt" }],
  },
  storefront: {
    title: "Програми на головній",
    subtitle: subtitleOf("Програми на головній"),
    buttonText: "Усі програми",
    buttonHref: "/storefront",
    ...GRID_WORDS,
  },
  reviews: { title: "Відгуки", subtitle: subtitleOf("Відгуки") },
  contact: ctaOf("Напиши нам"),
  seo: null,
  servedLocales: {
    hero: servedLocale,
    whyChoose: servedLocale,
    storefront: servedLocale,
    reviews: servedLocale,
    contact: servedLocale,
    seo: null,
  },
  productsList: [buildProduct({ servedLocale })],
  reviewsList: [
    {
      id: "ckreview0000000000000001",
      authorName: "Олена",
      authorRole: null,
      authorAvatar: null,
      text: "Тренуюся третій рік",
      rating: 5,
      isActive: true,
      createdAt: FIXED_DATE,
      updatedAt: FIXED_DATE,
    },
  ],
});

export const buildStorefrontPage = (servedLocale: LocaleCode): StorefrontProgramsPageData => ({
  hero: heroOf("Програми"),
  grid: { title: "Усі програми", subtitle: subtitleOf("Усі програми"), ...GRID_WORDS },
  cta: ctaOf("Є питання"),
  seo: null,
  servedLocales: { hero: servedLocale, grid: servedLocale, cta: servedLocale, seo: null },
  productsList: [buildProduct({ servedLocale })],
});

export const buildAboutPage = (servedLocale: LocaleCode): AboutPageData => ({
  hero: heroOf("Про тренера"),
  journey: {
    title: "Шлях",
    subtitle: subtitleOf("Шлях"),
    timeline: [{ id: "a", year: "2019", title: "Початок", description: "Перший зал" }],
  },
  credentials: {
    title: "Освіта",
    subtitle: subtitleOf("Освіта"),
    items: [{ id: "a", title: "Диплом", description: "Спортивний університет" }],
  },
  personal: {
    title: "Особисте",
    subtitle: subtitleOf("Особисте"),
    description: "Люблю гори",
    image: HERO_IMAGE,
    name: "Тренер",
    role: "Засновник",
  },
  cta: ctaOf("Почнімо"),
  seo: null,
  servedLocales: {
    hero: servedLocale,
    journey: servedLocale,
    credentials: servedLocale,
    personal: servedLocale,
    cta: servedLocale,
    seo: null,
  },
});

export const buildFaqPage = (servedLocale: LocaleCode): FaqPageData => ({
  hero: heroOf("Питання"),
  content: {
    title: "Відповіді",
    subtitle: subtitleOf("Відповіді"),
    items: [{ id: "a", question: "Скільки днів?", answer: "Чотири" }],
  },
  cta: ctaOf("Не знайшов"),
  seo: null,
  servedLocales: { hero: servedLocale, content: servedLocale, cta: servedLocale, seo: null },
});

export const CONTACT_FORM_WORDS = {
  title: "Напиши тренеру",
  subtitle: subtitleOf("Напиши тренеру"),
  successTitle: "Лист надіслано",
  successMessage: "Чекай на відповідь",
  submitLabel: "Відправити",
  sendAnotherLabel: "Написати ще",
  sendingLabel: "Відправляємо…",
  errorMessage: "Лист не пішов",
  nameRequiredMessage: "Напиши ім’я",
  messageRequiredMessage: "Напиши повідомлення",
  fieldLabels: {
    name: "Твоє ім’я",
    contact: "Пошта або телефон",
    program: "Програма",
    message: "Твоє повідомлення",
  },
  fieldPlaceholders: { contact: "Як відповісти", message: "Що цікавить" },
};

export const buildContactPage = (servedLocale: LocaleCode): ContactPageData => ({
  hero: heroOf("Зв’язок"),
  form: CONTACT_FORM_WORDS,
  seo: null,
  servedLocales: { hero: servedLocale, form: servedLocale, seo: null },
  programOptions: [{ slug: "strength", title: "Сила", servedLocale }],
});
