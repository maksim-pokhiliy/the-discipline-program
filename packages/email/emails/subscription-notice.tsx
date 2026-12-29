import { EmailLayout } from "../src/components/email-layout";
import {
  type SubscriptionNotice,
  subscriptionNoticeEmail,
} from "../src/templates/subscription-notice";
import { chargeFailedWording } from "../src/templates/subscription-wording";

const exampleProps: SubscriptionNotice = {
  ...chargeFailedWording({
    productTitle: "12-Week Strength Block",
    graceEndsAt: new Date("2027-03-12T12:05:00.000Z"),
    repeatAt: new Date("2027-03-11T12:05:00.000Z"),
    hasCard: true,
  }),
  profileUrl: "https://app.thedisciplineprogram.com/athlete/profile",
};

const SubscriptionNoticePreview = () => (
  <EmailLayout preview={subscriptionNoticeEmail.preview(exampleProps)}>
    {subscriptionNoticeEmail.Body(exampleProps)}
  </EmailLayout>
);

export default SubscriptionNoticePreview;
