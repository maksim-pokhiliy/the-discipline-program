"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { useCurrentUserRole } from "@repo/auth/client";
import { type AdminUserView } from "@repo/contracts/coaching/admin-user-view";
import { UserRole } from "@repo/contracts/iam/auth";
import { updateUserSchema, type UpdateUserData } from "@repo/contracts/iam/user";
import { notifyError } from "@repo/query";
import { FormView } from "@repo/ui";

import { useUpdateUser } from "@app/lib/hooks";

import { UserDetailSection } from "../../sections";

type UserDetailFormProps = {
  user: AdminUserView;
};

export const UserDetailForm: React.FC<UserDetailFormProps> = ({ user }) => {
  const canMutateUsers = useCurrentUserRole() === UserRole.ADMIN;

  const { mutate: updateUser, isPending } = useUpdateUser();

  const methods = useForm<UpdateUserData>({
    resolver: zodResolver(updateUserSchema.omit({ email: true })),
    defaultValues: {
      name: user.name ?? "",
      role: user.role,
      timezone: user.timezone,
      coachIds: user.athleteProfile?.assignedCoaches.map((c) => c.id) ?? [],
    },
  });

  const onSubmit = (data: UpdateUserData) => {
    const payload: UpdateUserData =
      data.role !== undefined && data.role !== UserRole.ATHLETE
        ? { ...data, coachIds: undefined }
        : data;

    updateUser(
      { user, data: payload },
      { onError: (error) => notifyError(error, "Failed to update user") },
    );
  };

  return (
    <FormView
      methods={methods}
      onSubmit={onSubmit}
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
