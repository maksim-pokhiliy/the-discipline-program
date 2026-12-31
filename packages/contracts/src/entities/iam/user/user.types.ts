import { type z } from "zod";

import {
  type adminUserListItemSchema,
  type createUserSchema,
  type letterOutcomeSchema,
  type updateUserRoleSchema,
  type updateUserSchema,
  type userSchema,
  type userSearchResultSchema,
} from "./user.schema";

export type User = z.infer<typeof userSchema>;
export type AdminUserListItem = z.infer<typeof adminUserListItemSchema>;
export type UserSearchResult = z.infer<typeof userSearchResultSchema>;
export type UpdateUserRoleData = z.infer<typeof updateUserRoleSchema>;
export type CreateUserData = z.infer<typeof createUserSchema>;
export type UpdateUserData = z.infer<typeof updateUserSchema>;
export type LetterOutcome = z.infer<typeof letterOutcomeSchema>;
