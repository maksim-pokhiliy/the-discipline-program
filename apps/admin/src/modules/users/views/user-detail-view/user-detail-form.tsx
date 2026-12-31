"use client";

import { useEffect, useRef } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type UseFormReturn } from "react-hook-form";

import { useCurrentUserRole } from "@repo/auth/client";
import { type AdminUserView } from "@repo/contracts/coaching/admin-user-view";
import { UserRole } from "@repo/contracts/iam/auth";
import { updateUserSchema, type UpdateUserData } from "@repo/contracts/iam/user";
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

const useEmailRefusal = ({
  setError,
}: UseFormReturn<UpdateUserData>): ((error: Error) => boolean) => {
  const isStanding = useRef(false);

  useEffect(() => {
    isStanding.current = true;

    return () => {
      isStanding.current = false;
    };
  }, []);

  return (error) => {
    const message = requestFieldErrorOf(error, "email", EMAIL_TAKEN);

    if (message === null || !isStanding.current) {
      return false;
    }

    setError("email", { type: "server", message });

    return true;
  };
};

export const UserDetailForm: React.FC<UserDetailFormProps> = ({ user }) => {
  const canMutateUsers = useCurrentUserRole() === UserRole.ADMIN;
  const methods = useForm<UpdateUserData>({
    resolver: zodResolver(updateUserSchema),
    defaultValues: valuesOf(user),
  });
  const { defaultValues: openedWith } = methods.formState;
  const { mutate: updateUser, isPending } = useUpdateUser({
    takeRefusal: useEmailRefusal(methods),
  });

  useFocusOnRefusedEmail(methods, isPending);

  return (
    <FormView
      methods={methods}
      onSubmit={(data) => updateUser({ user, data: toRequest(data, openedWith?.email) })}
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
