"use client";

import { Grid, MenuItem, Stack, TextField } from "@mui/material";
import { Controller, useFormContext, useWatch } from "react-hook-form";

import { UserRole } from "@repo/contracts/iam/auth";
import { type CreateUserData, type UpdateUserData } from "@repo/contracts/iam/user";
import { TimezoneAutocomplete } from "@repo/ui";

import { FormCard } from "@app/lib/components/form-card";

import { ROLE_CONFIG } from "../constants";

import { AthleteCoachPicker } from "./athlete-coach-picker";

type UserFormProps = {
  isEdit?: boolean;
  isLoading?: boolean;
  isReadOnly?: boolean;
};

type UserFormValues = CreateUserData & UpdateUserData;

const EMAIL_CHANGE_NOTE =
  "If you change the email, the person is signed out and gets a letter at the new address.";

const CREATE_ROLE_OPTIONS: readonly UserRole[] = [UserRole.ATHLETE, UserRole.COACH];

export const UserForm = ({
  isEdit = false,
  isLoading = false,
  isReadOnly = false,
}: UserFormProps) => {
  const {
    control,
    register,
    formState: { errors },
  } = useFormContext<UserFormValues>();
  const currentRole = useWatch({ control, name: "role" });

  const roleOptions = isEdit ? Object.values(UserRole) : CREATE_ROLE_OPTIONS;
  const emailNote = isEdit && !isReadOnly ? EMAIL_CHANGE_NOTE : undefined;
  const readOnlySlotProps = { input: { readOnly: isReadOnly } };

  return (
    <Grid container spacing={3}>
      <Grid size={{ xs: 12, lg: 8 }}>
        <Stack spacing={3}>
          <FormCard title="Account">
            <Stack spacing={3}>
              <TextField
                label="Email"
                placeholder="user@example.com"
                variant="outlined"
                fullWidth
                disabled={isLoading}
                slotProps={readOnlySlotProps}
                error={!!errors.email}
                helperText={errors.email?.message ?? emailNote}
                {...register("email")}
              />

              <TextField
                label="Name"
                placeholder="e.g. Jane Doe"
                variant="outlined"
                fullWidth
                disabled={isLoading}
                slotProps={readOnlySlotProps}
                error={!!errors.name}
                helperText={errors.name?.message}
                {...register("name", {
                  setValueAs: (value: unknown) => {
                    if (typeof value !== "string") {
                      return value;
                    }

                    const trimmed = value.trim();

                    return trimmed === "" ? null : trimmed;
                  },
                })}
              />
            </Stack>
          </FormCard>
        </Stack>
      </Grid>

      <Grid size={{ xs: 12, lg: 4 }}>
        <Stack spacing={3}>
          <FormCard title="Access">
            <Stack spacing={3}>
              <Controller
                name="role"
                control={control}
                render={({ field }) => (
                  <TextField
                    {...field}
                    label="Role"
                    select
                    variant="outlined"
                    fullWidth
                    disabled={isLoading}
                    slotProps={readOnlySlotProps}
                    error={!!errors.role}
                    helperText={errors.role?.message}
                  >
                    {roleOptions.map((role) => (
                      <MenuItem key={role} value={role}>
                        {ROLE_CONFIG[role].label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />

              {isEdit && (
                <Controller
                  name="timezone"
                  control={control}
                  render={({ field }) => (
                    <TimezoneAutocomplete
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      disabled={isLoading}
                      readOnly={isReadOnly}
                      error={!!errors.timezone}
                      helperText={errors.timezone?.message}
                    />
                  )}
                />
              )}

              {currentRole === UserRole.ATHLETE && (
                <AthleteCoachPicker
                  control={control}
                  errors={errors}
                  isDisabled={isLoading}
                  isReadOnly={isReadOnly}
                />
              )}
            </Stack>
          </FormCard>
        </Stack>
      </Grid>
    </Grid>
  );
};
