import { type User } from "@prisma/client";

export const recipientNameOf = (
  _account: Pick<User, "name" | "password" | "isNameFromPurchase">,
): string | null => {
  throw new Error("recipientNameOf is not implemented");
};
