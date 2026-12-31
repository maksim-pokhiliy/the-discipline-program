import { type PageSet } from "./words.types";

export const enWords = {
  frame: {
    title: "The Discipline Program",
    description: "Coach & Athlete training platform",
    notifications: "Notifications",
    changeLanguage: "Change language",
  },
  fields: {
    email: "Email",
    password: "Password",
    showPassword: "Show password",
    hidePassword: "Hide password",
  },
  newPassword: {
    hint: {
      one: "At least {count} characters",
      other: "At least {count} characters",
    },
    tooShort: {
      one: "String must contain at least {count} character(s)",
      other: "String must contain at least {count} character(s)",
    },
    tooLong: {
      one: "String must contain at most {count} character(s)",
      other: "String must contain at most {count} character(s)",
    },
    confirm: "Confirm password",
    mismatch: "Passwords do not match",
    unexpected: "An unexpected error occurred. Please try again.",
  },
  login: {
    tagline: "Your Discipline dictates your success.",
    wrongCredentials: "Invalid email or password",
    unreachable: "Could not reach the server. Check your connection and try again.",
    closeAlert: "Close",
    forgotPassword: "Forgot password?",
    welcomeBack: "Welcome back",
    submit: "Sign In",
    submitting: "Signing in...",
    emailInvalid: "Invalid email address",
    passwordTooShort: {
      one: "Password must be at least {count} characters",
      other: "Password must be at least {count} characters",
    },
    passwordTooLong: {
      one: "Password must be at most {count} characters",
      other: "Password must be at most {count} characters",
    },
  },
  invite: {
    title: "Welcome, {name}",
    titleWithoutName: "Welcome",
    line: "Set your password to activate your account.",
    expiresSoon: "This invite expires soon.",
    expiresInHours: {
      one: "This invite expires in {count} hour.",
      other: "This invite expires in {count} hours.",
    },
    expiresInDays: {
      one: "This invite expires in {count} day.",
      other: "This invite expires in {count} days.",
    },
    timezone: "Timezone: {timezone} — you can change it later in settings",
    submit: "Set password and continue",
    submitting: "Setting password...",
    gone: "This invite link is no longer valid",
    failed: "Could not complete your invite. Please try again.",
    welcome: "Welcome to The Discipline Program",
    passwordSet: "Password set. Please sign in to continue.",
  },
  letterAgain: {
    title: "This link no longer works",
    line: "It may have expired, or a newer letter has replaced it.",
    text: "We can send you a new letter with a link to set your password.",
    send: "Send a new letter",
    sending: "Sending...",
    sentTitle: "Check your inbox",
    sentLine: "A new letter is on its way.",
    sentText:
      "Open the link in it to set your password. If the letter does not come, look in your spam folder.",
    toLogin: "Go to login",
    gone: "This link cannot bring a new letter.",
    tooMany:
      "Three letters were sent in the last 24 hours. Use the newest one, or try again later.",
    failed: "Could not send the letter. Please try again.",
  },
  inviteInvalid: {
    title: "Invite no longer valid",
    line: "This invite link may have expired or already been used.",
    text: "Please contact your coach to request a new invite.",
    toLogin: "Go to login",
  },
  forgotPassword: {
    title: "Forgot your password?",
    line: "Enter your email and we'll send you a reset link.",
    sent: "If an account exists for that email, we've sent a password reset link. Check your inbox.",
    toLogin: "Back to login",
    failed: "Something went wrong. Please try again.",
    emailInvalid: "Invalid email",
    submit: "Send reset link",
    submitting: "Sending...",
  },
  resetPassword: {
    title: "Reset your password",
    line: "Choose a new password for your account.",
    submit: "Update password",
    submitting: "Updating password...",
    gone: "This password reset link is no longer valid",
    failed: "Could not reset your password. Please try again.",
    updated: "Password updated. Please sign in with your new password.",
  },
  resetInvalid: {
    title: "Reset link no longer valid",
    line: "This password reset link may have expired or already been used.",
    text: "Request a new link from the forgot-password page.",
    requestNew: "Request a new link",
    toLogin: "Back to login",
  },
} as const;

export const en: PageSet = { name: "English", tag: "en-GB", words: enWords };
