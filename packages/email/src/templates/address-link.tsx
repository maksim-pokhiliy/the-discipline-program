import { defineEmail } from "../render";

export type AddressLinkEmailProps = {
  inviteUrl: string;
  address: string;
  recipientName?: string | null;
  expiresInHours: number;
  language?: string;
};

export const addressLinkEmail = defineEmail<AddressLinkEmailProps>({
  subject: () => {
    throw new Error("The subject of addressLinkEmail is not implemented");
  },
  preview: () => {
    throw new Error("The preview of addressLinkEmail is not implemented");
  },
  Body: () => {
    throw new Error("The body of addressLinkEmail is not implemented");
  },
});
