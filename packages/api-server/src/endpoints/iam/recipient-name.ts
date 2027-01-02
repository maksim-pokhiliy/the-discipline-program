import { type User } from "@prisma/client";

export const recipientNameOf = ({
  name,
  password,
  isNameFromPurchase,
}: Pick<User, "name" | "password" | "isNameFromPurchase">): string | null =>
  password === null && isNameFromPurchase ? null : name;
