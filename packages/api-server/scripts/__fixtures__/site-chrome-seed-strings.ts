type Words = Readonly<Record<string, string>>;

export const CHROME_UK: Readonly<Record<string, Words>> = {
  "site:navigation": {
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
  },
  "site:footer": {
    tagline: "Твоя дисципліна визначає твій успіх",
    subcopy: "Зміни свою форму завдяки дисципліні",
    rightsLabel: "Усі права захищено.",
    originLabel: "Створено в Україні.",
  },
  "site:leadForm": {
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
  },
  "site:errors": {
    notFoundTitle: "Сторінку не знайдено",
    errorGlyph: "Помилка",
    errorTitle: "Щось пішло не так",
    errorIdLabel: "Код помилки:",
    retryLabel: "Спробувати ще раз",
    homeLabel: "На головну",
  },
};

export const GRID_LABELS_UK: Words = {
  freeLabel: "Безкоштовно",
  cardActionLabel: "Детальніше",
  modalDismissLabel: "Закрити",
  modalActionLabel: "Почати",
};

export const GRID_LABELS_EN: Words = {
  freeLabel: "Free",
  cardActionLabel: "Learn More",
  modalDismissLabel: "Close",
  modalActionLabel: "Get started",
};

export const CONTACT_MESSAGES_UK: Words = {
  nameRequiredMessage: "Вкажи ім’я",
  messageRequiredMessage: "Напиши повідомлення",
};

export const CONTACT_MESSAGES_EN: Words = {
  nameRequiredMessage: "Name is required",
  messageRequiredMessage: "Message is required",
};
