import { Fragment } from "react";

import { EmailLayout } from "../src/components/email-layout";
import { passwordResetEmail, type PasswordResetEmailProps } from "../src/templates/password-reset";
import { LETTER_SETS } from "../src/words/sets";

const exampleProps: PasswordResetEmailProps = {
  resetUrl: "https://app.thedisciplineprogram.com/reset-password/example-token-123",
  recipientName: "Alex",
  expiresInHours: 1,
};

const PasswordResetPreview = () => (
  <EmailLayout preview={passwordResetEmail.preview(exampleProps)}>
    {Object.keys(LETTER_SETS).map((language) => (
      <Fragment key={language}>{passwordResetEmail.Body({ ...exampleProps, language })}</Fragment>
    ))}
  </EmailLayout>
);

export default PasswordResetPreview;
