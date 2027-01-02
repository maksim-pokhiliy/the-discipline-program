"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { AUTH_ROUTES } from "@repo/auth";
import { signOut, useCurrentUserId } from "@repo/auth/client";
import { type AdminUserView } from "@repo/contracts/coaching/admin-user-view";
import { type ResendInviteResponse } from "@repo/contracts/iam/invite-token";
import type {
  CreateUserData,
  GetUsersPageDataResponse,
  UpdateUserData,
  UpdateUserResponse,
  UpdateUserRoleData,
  User,
} from "@repo/contracts/iam/user";
import { createCrudHooks, notifyError, STALE_TIMES } from "@repo/query";
import { formatDate } from "@repo/shared";

import { api } from "../api";
import { adminKeys } from "../api/keys";

import { useNavigate } from "./use-navigate";

const WARNING_MS = 10_000;
const USER_UPDATED = "User updated successfully";
const UPDATE_FAILED = "Failed to update user";

const userHooks = createCrudHooks<GetUsersPageDataResponse, User, CreateUserData>({
  entityName: "User",
  keys: adminKeys.users,
  api: {
    getPageData: api.users.getPageData,
    getById: api.users.getById,
    create: api.users.create,
    delete: api.users.delete,
  },
  redirectTo: "/users",
  useNavigate,
  additionalInvalidateKeys: [adminKeys.dashboard(), adminKeys.users.coaches()],
});

export const useUsersPageData = userHooks.usePageData;
export const useCreateUser = userHooks.useCreate;
export const useDeleteUser = userHooks.useDelete;

export const useUser = (id: string) =>
  useQuery({
    queryKey: adminKeys.users.byId(id),
    queryFn: () => api.users.getById(id),
    enabled: !!id,
  });

export const useCoachesList = () =>
  useQuery({
    queryKey: adminKeys.users.coaches(),
    queryFn: api.users.getCoaches,
    staleTime: STALE_TIMES.FIVE_MINUTES,
  });

const readUserAgain = (queryClient: QueryClient, id: string): void => {
  queryClient.removeQueries({ queryKey: adminKeys.users.byId(id), type: "inactive" });
  queryClient.invalidateQueries({ queryKey: adminKeys.users.page() });
  queryClient.invalidateQueries({ queryKey: adminKeys.users.byId(id) });
  queryClient.invalidateQueries({ queryKey: adminKeys.users.coaches() });
  queryClient.invalidateQueries({ queryKey: adminKeys.dashboard() });
};

const tellOfUpdate = ({ email, letter }: UpdateUserResponse, hasPassword: boolean): void => {
  switch (letter) {
    case "NOT_DUE":
      toast.success(USER_UPDATED);

      return;
    case "SENT":
      toast.success(`${USER_UPDATED}. A letter went to ${email}.`);

      return;
    case "NOT_CONFIRMED": {
      const whatToDo = hasPassword
        ? "Tell the person yourself to sign in with this address."
        : "Open the user and press “Resend invite”.";

      toast.warning(
        `The email is changed, but we could not confirm that the letter to ${email} went out. ${whatToDo}`,
        { duration: WARNING_MS },
      );
    }
  }
};

type UpdateUserOptions = { takeRefusal: (error: Error) => boolean };

export const useUpdateUser = ({ takeRefusal }: UpdateUserOptions) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const currentUserId = useCurrentUserId();

  return useMutation<
    UpdateUserResponse,
    Error,
    { user: Pick<AdminUserView, "id" | "hasPassword">; data: UpdateUserData }
  >({
    mutationFn: ({ user, data }) => api.users.update(user.id, data),

    onSuccess: (updated, { user }) => {
      if (updated.letter !== "NOT_DUE" && user.id === currentUserId) {
        void signOut({ callbackUrl: AUTH_ROUTES.LOGIN });

        return;
      }

      tellOfUpdate(updated, user.hasPassword);
      readUserAgain(queryClient, updated.id);
      navigate("/users");
    },

    onError: (error) => {
      if (!takeRefusal(error)) {
        notifyError(error, UPDATE_FAILED);
      }
    },
  });
};

export const useUpdateUserRole = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateUserRoleData }) =>
      api.users.updateRole(id, data),

    onSuccess: (_, { id }) => {
      toast.success(USER_UPDATED);
      readUserAgain(queryClient, id);
    },

    onError: (error: Error) => {
      notifyError(error, UPDATE_FAILED);
    },
  });
};

export const useResendInvite = () => {
  const queryClient = useQueryClient();

  return useMutation<ResendInviteResponse, Error, Pick<AdminUserView, "id" | "email">>({
    mutationFn: ({ id }) => api.users.resendInvite(id),

    onSuccess: (result, { id, email }) => {
      const expiresAt =
        result.expiresAt instanceof Date ? result.expiresAt : new Date(result.expiresAt);

      if (result.letter === "SENT") {
        toast.success(`Invite resent to ${email} — expires at ${formatDate(expiresAt, "medium")}`);
      } else {
        toast.warning(
          "A new invite link is ready, but we could not confirm that the letter went out. Wait a minute, then press “Resend invite” again.",
          { duration: WARNING_MS },
        );
      }

      queryClient.invalidateQueries({ queryKey: adminKeys.users.byId(id) });
      queryClient.invalidateQueries({ queryKey: adminKeys.users.page() });
    },

    onError: (error) => {
      notifyError(error, "Failed to resend invite");
    },
  });
};
