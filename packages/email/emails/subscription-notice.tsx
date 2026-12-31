import { Fragment } from "react";

import { EmailLayout } from "../src/components/email-layout";
import {
  type SubscriptionNotice,
  subscriptionNoticeEmail,
} from "../src/templates/subscription-notice";
import { chargeFailedWording } from "../src/templates/subscription-wording";
import { LETTER_SETS } from "../src/words/sets";

const examplePropsOf = (language = "en"): SubscriptionNotice => ({
  ...chargeFailedWording(
    {
      productTitle: "12-Week Strength Block",
      graceEndsAt: new Date("2027-03-12T12:05:00.000Z"),
      repeatAt: new Date("2027-03-11T12:05:00.000Z"),
      hasCard: true,
    },
    language,
  ),
  profileUrl: "https://app.thedisciplineprogram.com/athlete/profile",
  language,
});

const SubscriptionNoticePreview = () => (
  <EmailLayout preview={subscriptionNoticeEmail.preview(examplePropsOf())}>
    {Object.keys(LETTER_SETS).map((language) => (
      <Fragment key={language}>{subscriptionNoticeEmail.Body(examplePropsOf(language))}</Fragment>
    ))}
  </EmailLayout>
);

export default SubscriptionNoticePreview;
