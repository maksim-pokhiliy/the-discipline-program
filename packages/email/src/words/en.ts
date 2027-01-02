import { type WordsLike } from "@repo/shared";

export const enTexts = {
  layout: {
    wordmark: "THE DISCIPLINE PROGRAM",
    footer: "The Discipline Program · This is an automated message.",
    copyLink: "Or copy this link:",
    moment: "{date}, {time} Kyiv time",
    notExpected: "If you did not expect this email, you can safely ignore it.",
  },
  greeting: {
    named: "Hi {name},",
    plain: "Hi,",
  },
  invitation: {
    subject: "You've been invited",
    preview: "You've been invited — set your password to get started",
    text: "You've been invited to join The Discipline Program. Use the button below to set your password and activate your account.",
    button: "Set your password",
    expires: {
      one: "This invitation link expires in {count} hours.",
      other: "This invitation link expires in {count} hours.",
    },
  },
  reset: {
    subject: "Reset your password",
    text: "We received a request to reset the password for your account. Use the button below to choose a new password.",
    button: "Choose a new password",
    expires: {
      one: "This link expires in {count} hour(s).",
      other: "This link expires in {count} hour(s).",
    },
    notAsked:
      "If you didn't request a password reset, you can safely ignore this email — your password will not change.",
  },
  changedAddress: {
    subject: "Your account has a new email",
    changed: "Your account at The Discipline Program is now linked to {email}.",
    samePassword: "Use this email to sign in from now on. Your password is the same.",
    unknownPassword:
      "If you do not know the password, choose “Forgot password?” on the sign-in page and set a new one.",
    signIn: "Sign in",
  },
  subjects: {
    paid: "Payment received: {program}",
    renewed: "Renewed: {program}",
    chargeFailed: "Payment failed: {program}",
    lastDay: "Your access is about to close: {program}",
    closed: "Your access is closed: {program}",
    canceled: "Cancelled: {program}",
    endsSoon: "Ending on {date}: {program}",
    programClosed: "No more renewals: {program}",
    noPassword: "Not renewed: {program}",
    passwordReminder: "Set your password by {date}: {program}",
  },
  lines: {
    paid: "We received your payment of {amount} for {program}.",
    accessUntil: "Your access lasts until {end}.",
    accessNowUntil: "Your access now lasts until {date}.",
    accessEndedOn: "Your access ended on {date}.",
    accessEnded: "Your access has ended.",
    accessEndedAtCancel: "Your access ended when you cancelled.",
    renewsItself: "It renews by itself, and the next charge is on {date}.",
    doesNotRenew: "It does not renew by itself.",
    staysCancelled: "Your subscription stays cancelled, so there will be no further charge.",
    nextCharge: "The next charge is on {date}.",
    noFurtherCharge: "There will be no further charge.",
    setPassword:
      "Your account has no password yet. Set it with the button below, and you can sign in.",
    paidUntil: "{program} is paid until {moment}.",
    noPasswordNoRenewal:
      "If your account still has no password on {date}, the subscription will not renew.",
    charged: "We charged {amount} to your card for {program}.",
    noCardForPayment:
      "We could not take the payment for {program}, because we have no card for it.",
    cardNotCharged: "We could not charge your card for {program}.",
    openInGrace: "Your access stays open for 48 hours until {moment}.",
    willTryAgain: "We will try the same card once more after {moment}.",
    payWithNewCard: "To keep your access, open your profile and pay with a new card.",
    tryAgainOrNewCard:
      "To keep your access, open your profile and try the card again, or pay with a new one.",
    stillNoCard: "We still have no card for {program}.",
    triedAgain: "We tried your card again for {program}, and the payment did not go through.",
    closesOn: "Your access closes on {moment}.",
    noMoreTries: "We will not charge this card again on our own.",
    closedUnpaid: "We did not receive the payment for {program}, so your access is closed.",
    buyAgainInProfile: "To come back, open your profile and buy it again.",
    youCancelled: "You cancelled {program}.",
    programEndsOn: "Your access to {program} ends on {date}.",
    payNextPeriod: "To continue, open your profile and pay for the next period.",
    programUnavailable:
      "{program} is no longer available to you, so your subscription will not renew.",
    notRenewedNoPassword:
      "Your subscription to {program} did not renew, because your account had no password when the paid period ended.",
    noMoneyTaken: "We did not take any money for a new period.",
    buyAgainOnSite: "To come back, buy it again on the site.",
  },
  buttons: {
    setPassword: "Set your password",
    openProfile: "Open your profile",
    seePrograms: "See the programs",
  },
  link: {
    works: {
      one: "This link works for {count} hours, until {moment}.",
      other: "This link works for {count} hours, until {moment}.",
    },
    stops: "If you ask for a new letter, this link stops working.",
  },
} as const;

export type LetterTexts = WordsLike<typeof enTexts>;

export type LetterSet = {
  format: { tag: string; amount: string };
  texts: LetterTexts;
};

export const en: LetterSet = {
  format: { tag: "en-GB", amount: "{value} {code}" },
  texts: enTexts,
};
