type NoticeFacts = { productTitle: string };

export type PaidNoticeFacts = NoticeFacts & {
  amountCents: number;
  currency: string;
  accessEndsAt: Date;
  nextChargeAt: Date | null;
  isCanceled: boolean;
  isPasswordMissing?: boolean;
};

export type ChargeFailedNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  repeatAt: Date;
  hasCard: boolean;
};

export type LastDayNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  hasCard: boolean;
  hasRetryLeft: boolean;
};

export type ClosedNoticeFacts = NoticeFacts & { canBuyAgain: boolean };

export type CanceledNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isAccessOver: boolean;
};

export type EndsSoonNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  canBuyAgain: boolean;
};

export type ProgramClosedNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isInGrace: boolean;
  isAccessOver: boolean;
};

export type NoPasswordNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isInGrace: boolean;
  isAccessOver: boolean;
  canBuyAgain: boolean;
};

export type PasswordReminderNoticeFacts = NoticeFacts & { accessEndsAt: Date };

export type NewcomerNoticeFacts = PaidNoticeFacts & { isInGrace: boolean; isAccessOver: boolean };
