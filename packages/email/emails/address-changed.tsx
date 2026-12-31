import { Fragment } from "react";

import { EmailLayout } from "../src/components/email-layout";
import {
  addressChangedEmail,
  type AddressChangedEmailProps,
} from "../src/templates/address-changed";
import { LETTER_SETS } from "../src/words/sets";

const exampleProps: AddressChangedEmailProps = {
  address: "alex@example.com",
  signInUrl: "https://app.thedisciplineprogram.com/login",
  recipientName: "Alex",
};

const AddressChangedPreview = () => (
  <EmailLayout preview={addressChangedEmail.preview(exampleProps)}>
    {Object.keys(LETTER_SETS).map((language) => (
      <Fragment key={language}>{addressChangedEmail.Body({ ...exampleProps, language })}</Fragment>
    ))}
  </EmailLayout>
);

export default AddressChangedPreview;
