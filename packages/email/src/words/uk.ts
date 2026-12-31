import { type LetterSet, type LetterTexts } from "./en";

const ukTexts: LetterTexts = {
  layout: {
    wordmark: "THE DISCIPLINE PROGRAM",
    footer: "The Discipline Program · Це автоматичний лист.",
    copyLink: "Або скопіюй це посилання:",
    moment: "{date}, {time} за Києвом",
    notExpected: "Якщо цей лист прийшов помилково, просто не зважай на нього.",
  },
  greeting: {
    named: "Привіт, {name}!",
    plain: "Привіт!",
  },
  invitation: {
    subject: "Запрошення до The Discipline Program",
    preview: "Запрошуємо тебе до The Discipline Program: встанови пароль, щоб почати",
    text: "Запрошуємо тебе до The Discipline Program. Натисни кнопку нижче, щоб встановити пароль і активувати акаунт.",
    button: "Встановити пароль",
    expires: {
      one: "Посилання діє {count} годину.",
      few: "Посилання діє {count} години.",
      many: "Посилання діє {count} годин.",
      other: "Посилання діє {count} години.",
    },
  },
  reset: {
    subject: "Встанови новий пароль",
    text: "Ми отримали запит на зміну пароля. Натисни кнопку нижче, щоб встановити новий.",
    button: "Встановити новий пароль",
    expires: {
      one: "Посилання діє {count} годину.",
      few: "Посилання діє {count} години.",
      many: "Посилання діє {count} годин.",
      other: "Посилання діє {count} години.",
    },
    notAsked: "Якщо запит не від тебе, просто не зважай на цей лист: пароль не зміниться.",
  },
  changedAddress: {
    subject: "Новий email твого акаунта",
    changed: "Твій акаунт у The Discipline Program тепер прив’язано до {email}.",
    samePassword: "Відтепер входь із цим email. Пароль той самий.",
    unknownPassword:
      "Якщо не знаєш пароля, натисни «Не пам’ятаєш пароль?» на сторінці входу і встанови новий.",
    signIn: "Увійти",
  },
  subjects: {
    paid: "Оплату отримано: {program}",
    renewed: "Підписку продовжено: {program}",
    chargeFailed: "Оплата не пройшла: {program}",
    lastDay: "Доступ скоро закриється: {program}",
    closed: "Доступ закрито: {program}",
    canceled: "Підписку скасовано: {program}",
    endsSoon: "Доступ закінчується {date}: {program}",
    programClosed: "Підписка не продовжиться: {program}",
    noPassword: "Підписку не продовжено: {program}",
  },
  lines: {
    paid: "Ми отримали оплату за «{program}»: {amount}.",
    accessUntil: "Доступ відкрито до {end}.",
    accessNowUntil: "Тепер доступ відкрито до {date}.",
    accessEndedOn: "Доступ закінчився {date}.",
    accessEnded: "Доступ закінчився.",
    accessEndedAtCancel: "Доступ закрився після скасування.",
    renewsItself: "Підписка продовжиться автоматично, наступне списання буде {date}.",
    doesNotRenew: "Автоматично доступ не продовжиться.",
    staysCancelled: "Підписка лишається скасованою, тож списань більше не буде.",
    nextCharge: "Наступне списання буде {date}.",
    noFurtherCharge: "Списань більше не буде.",
    setPassword: "В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.",
    noPasswordNoRenewal: "Якщо до {date} пароля не буде, підписка не продовжиться.",
    charged: "Ми списали з картки {amount} за «{program}».",
    noCardForPayment: "Ми не змогли отримати оплату за «{program}», бо не маємо збереженої картки.",
    cardNotCharged: "Не вдалося списати з картки оплату за «{program}».",
    openInGrace: "Доступ лишається відкритим ще 48 годин, до {moment}.",
    willTryAgain: "Ми спробуємо списати з цієї картки ще раз після {moment}.",
    payWithNewCard: "Щоб зберегти доступ, відкрий профіль і оплати новою карткою.",
    tryAgainOrNewCard:
      "Щоб зберегти доступ, відкрий профіль і спробуй цю картку ще раз або оплати новою.",
    stillNoCard: "Ми досі не маємо картки, щоб отримати оплату за «{program}».",
    triedAgain: "Ми ще раз спробували списати оплату за «{program}», але вона не пройшла.",
    closesOn: "Доступ закриється {moment}.",
    noMoreTries: "Самі ми більше не списуватимемо з цієї картки.",
    closedUnpaid: "Ми не отримали оплату за «{program}», тому доступ закрито.",
    buyAgainInProfile: "Щоб повернутися, відкрий профіль і купи доступ ще раз.",
    youCancelled: "Підписку на «{program}» скасовано.",
    programEndsOn: "Доступ до «{program}» закінчується {date}.",
    payNextPeriod: "Щоб продовжити, відкрий профіль і оплати наступний період.",
    programUnavailable: "Підписка на «{program}» не продовжиться, бо програма більше недоступна.",
    notRenewedNoPassword:
      "Підписка на «{program}» не продовжилася, бо на кінець оплаченого періоду в акаунті не було пароля.",
    noMoneyTaken: "За новий період ми нічого не списали.",
    buyAgainOnSite: "Щоб повернутися, купи доступ ще раз на сайті.",
  },
  buttons: {
    setPassword: "Встановити пароль",
    openProfile: "Відкрити профіль",
    seePrograms: "Переглянути програми",
  },
  link: {
    works: {
      one: "Посилання діє {count} годину, до {moment}.",
      few: "Посилання діє {count} години, до {moment}.",
      many: "Посилання діє {count} годин, до {moment}.",
      other: "Посилання діє {count} години, до {moment}.",
    },
    stops: "Якщо попросиш новий лист, це посилання перестане діяти.",
  },
};

export const uk: LetterSet = {
  format: { tag: "uk-UA", amount: "{value}\u00A0{symbol}" },
  texts: ukTexts,
};
