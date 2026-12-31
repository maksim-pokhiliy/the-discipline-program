import { type User } from "@prisma/client";

import { UserRole } from "@repo/contracts/iam/auth";
import {
  addressChangedEmail,
  addressLinkEmail,
  letterLanguageOf,
  type RenderedEmail,
  renderEmail,
} from "@repo/email";
import { baseEnv } from "@repo/env/base";

import { deliverInRequest } from "../../infrastructure/email/deliver-in-request";
import { type EmailDelivery } from "../../infrastructure/email/email-delivery";
import { ROLE_MAP } from "../../mappers/iam";

import { type AddressChange } from "./address-change";
import { recipientNameOf } from "./recipient-name";
import { inviteUrlOf, linkHoursOf } from "./send-invitation-email";

type DeliverChangedAddressEmailInput = {
  account: Pick<
    User,
    "id" | "email" | "name" | "role" | "password" | "locale" | "isNameFromPurchase" | "tokenVersion"
  >;
  link: AddressChange["link"];
};

const signInUrlOf = (language: string): string =>
  `${baseEnv.NEXT_PUBLIC_PLATFORM_URL}/login?lang=${language}`;

const renderLetter = ({
  account,
  link,
}: DeliverChangedAddressEmailInput): Promise<RenderedEmail> => {
  const language = letterLanguageOf(account.locale);
  const common = { address: account.email, recipientName: recipientNameOf(account), language };

  if (link !== null) {
    return renderEmail(addressLinkEmail, {
      ...common,
      inviteUrl: inviteUrlOf(link.plainToken, language),
      expiresInHours: linkHoursOf(link.expiresAt),
    });
  }

  return renderEmail(addressChangedEmail, {
    ...common,
    signInUrl: ROLE_MAP[account.role] === UserRole.ADMIN ? null : signInUrlOf(language),
  });
};

export const deliverChangedAddressEmail = async (
  input: DeliverChangedAddressEmailInput,
): Promise<EmailDelivery> => {
  const { id, email, tokenVersion } = input.account;

  return deliverInRequest({
    to: { email },
    email: await renderLetter(input),
    idempotencyKey: `address:${id}:${String(tokenVersion)}`,
  });
};
