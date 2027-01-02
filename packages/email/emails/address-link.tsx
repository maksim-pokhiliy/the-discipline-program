import { Fragment } from "react";

import { EmailLayout } from "../src/components/email-layout";
import { addressLinkEmail, type AddressLinkEmailProps } from "../src/templates/address-link";
import { LETTER_SETS } from "../src/words/sets";

const exampleProps: AddressLinkEmailProps = {
  inviteUrl: "https://app.thedisciplineprogram.com/invite/example-token-123",
  address: "alex@example.com",
  recipientName: "Alex",
  expiresInHours: 72,
};

const AddressLinkPreview = () => (
  <EmailLayout preview={addressLinkEmail.preview(exampleProps)}>
    {Object.keys(LETTER_SETS).map((language) => (
      <Fragment key={language}>{addressLinkEmail.Body({ ...exampleProps, language })}</Fragment>
    ))}
  </EmailLayout>
);

export default AddressLinkPreview;
