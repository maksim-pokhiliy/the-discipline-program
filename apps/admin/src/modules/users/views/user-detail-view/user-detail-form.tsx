"use client";

import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormReturn } from "react-hook-form";

import { useCurrentUserRole } from "@repo/auth/client";
import { type AdminUserView } from "@repo/contracts/coaching/admin-user-view";
import { UserRole } from "@repo/contracts/iam/auth";
import { updateUserSchema, type UpdateUserData } from "@repo/contracts/iam/user";
import { notifyError } from "@repo/query";
import { FormView } from "@repo/ui";

import { requestFieldErrorOf, useUpdateUser } from "@app/lib/hooks";

import { UserDetailSection } from "../../sections";

const EMAIL_TAKEN = "Another account already uses this email";

type UserDetailFormProps = {
  user: AdminUserView;
};

const valuesOf = (user: AdminUserView): UpdateUserData => ({
  email: user.email,
  name: user.name ?? "",
  role: user.role,
  timezone: user.timezone,
  coachIds: user.athleteProfile?.assignedCoaches.map((c) => c.id) ?? [],
});

const toRequest = (
  { email, ...rest }: UpdateUserData,
  openedWithEmail: string | undefined,
): UpdateUserData => {
  const data = email === openedWithEmail ? rest : { ...rest, email };

  return data.role !== undefined && data.role !== UserRole.ATHLETE
    ? { ...data, coachIds: undefined }
    : data;
};

const useFocusOnRefusedEmail = (
  { formState, setFocus }: UseFormReturn<UpdateUserData>,
  isPending: boolean,
): void => {
  const isEmailRefused = formState.errors.email?.type === "server";

  useEffect(() => {
    if (isEmailRefused && !isPending) {
      setFocus("email");
    }
  }, [isEmailRefused, isPending, setFocus]);
};

export const UserDetailForm: React.FC<UserDetailFormProps> = ({ user }) => {
  const canMutateUsers = useCurrentUserRole() === UserRole.ADMIN;
  const { mutate: updateUser, isPending } = useUpdateUser();
  const methods = useForm<UpdateUserData>({
    resolver: zodResolver(updateUserSchema),
    defaultValues: valuesOf(user),
  });
  const { defaultValues: openedWith } = methods.formState;

  useFocusOnRefusedEmail(methods, isPending);

  const onError = (error: Error): void => {
    const message = requestFieldErrorOf(error, "email", EMAIL_TAKEN);

    if (message !== null) {
      methods.setError("email", { type: "server", message });

      return;
    }

    notifyError(error, "Failed to update user");
  };

  return (
    <FormView
      methods={methods}
      onSubmit={(data) =>
        updateUser({ user, data: toRequest(data, openedWith?.email) }, { onError })
      }
      isPending={isPending}
      title="User Details"
      subtitle={user.email}
      backHref="/users"
      backLabel="Back to Users"
      isSubmitHidden={!canMutateUsers}
    >
      <UserDetailSection user={user} isPending={isPending} isReadOnly={!canMutateUsers} />
    </FormView>
  );
};
