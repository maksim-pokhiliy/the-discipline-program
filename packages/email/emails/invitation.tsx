import { Fragment } from "react";

import { EmailLayout } from "../src/components/email-layout";
import { invitationEmail, type InvitationEmailProps } from "../src/templates/invitation";
import { LETTER_SETS } from "../src/words/sets";

const exampleProps: InvitationEmailProps = {
  inviteUrl: "https://app.thedisciplineprogram.com/invite/example-token-123",
  recipientName: "Alex",
  expiresInHours: 48,
};

const InvitationPreview = () => (
  <EmailLayout preview={invitationEmail.preview(exampleProps)}>
    {Object.keys(LETTER_SETS).map((language) => (
      <Fragment key={language}>{invitationEmail.Body({ ...exampleProps, language })}</Fragment>
    ))}
  </EmailLayout>
);

export default InvitationPreview;
