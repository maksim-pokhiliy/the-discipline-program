import { type User } from "@prisma/client";

import { type EmailDelivery } from "../../infrastructure/email/email-delivery";

import { type AddressChange } from "./address-change";

type DeliverChangedAddressEmailInput = {
  account: Pick<
    User,
    "id" | "email" | "name" | "role" | "password" | "locale" | "isNameFromPurchase" | "tokenVersion"
  >;
  link: AddressChange["link"];
};

export const deliverChangedAddressEmail = async (
  _input: DeliverChangedAddressEmailInput,
): Promise<EmailDelivery> => {
  throw new Error("deliverChangedAddressEmail is not implemented");
};
