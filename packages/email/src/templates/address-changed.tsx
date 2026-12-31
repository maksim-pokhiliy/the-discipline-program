import { defineEmail } from "../render";

export type AddressChangedEmailProps = {
  address: string;
  signInUrl: string | null;
  recipientName?: string | null;
  language?: string;
};

export const addressChangedEmail = defineEmail<AddressChangedEmailProps>({
  subject: () => {
    throw new Error("The subject of addressChangedEmail is not implemented");
  },
  preview: () => {
    throw new Error("The preview of addressChangedEmail is not implemented");
  },
  Body: () => {
    throw new Error("The body of addressChangedEmail is not implemented");
  },
});
