import { defineEmail } from "../render";

export type SubscriptionNotice = {
  subject: string;
  paragraphs: string[];
  profileUrl: string;
};

const notImplemented = (): never => {
  throw new Error("subscriptionNoticeEmail is not implemented");
};

export const subscriptionNoticeEmail = defineEmail<SubscriptionNotice>({
  subject: notImplemented,
  preview: notImplemented,
  Body: notImplemented,
});
