"use client";

import { Grid } from "@mui/material";
import { type FieldErrors, type UseFormRegister } from "react-hook-form";

import {
  CONTACT_CONSTANTS,
  type CreateContactSubmissionRequest,
} from "@repo/contracts/cms/contact";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";

import { FormTextField } from "@app/lib/components/ui";
import { messageCounter } from "@app/lib/forms";
import { type ContactCopy, useSite } from "@app/lib/site";

import { ProgramField } from "./program-field";

type ContactFieldsProps = {
  register: UseFormRegister<CreateContactSubmissionRequest>;
  errors: FieldErrors<CreateContactSubmissionRequest>;
  messageLength: number;
  copy: ContactCopy;
  placeholders: NonNullable<ContactPageData["form"]>["fieldPlaceholders"];
  programOptions: ContactPageData["programOptions"];
  servedLocale: LocaleCode;
  disabled: boolean;
};

export const ContactFields = ({
  register,
  errors,
  messageLength,
  copy,
  placeholders,
  programOptions,
  servedLocale,
  disabled,
}: ContactFieldsProps) => {
  const { locale, chrome } = useSite();
  const shared = { within: servedLocale, disabled };

  return (
    <>
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, sm: 6 }}>
          <FormTextField
            field={register("name")}
            maxLength={CONTACT_CONSTANTS.MAX_NAME_LENGTH}
            label={copy.name}
            error={errors.name && copy.nameRequiredMessage}
            required
            {...shared}
          />
        </Grid>

        <Grid size={{ xs: 12, sm: 6 }}>
          <FormTextField
            field={register("contact")}
            maxLength={CONTACT_CONSTANTS.MAX_CONTACT_LENGTH}
            label={copy.contact}
            placeholder={placeholders?.contact}
            error={errors.contact && chrome.leadForm.words.contactRequiredMessage}
            required
            {...shared}
          />
        </Grid>
      </Grid>

      <ProgramField
        field={register("program")}
        label={copy.program}
        options={programOptions}
        {...shared}
      />

      <FormTextField
        field={register("message")}
        maxLength={CONTACT_CONSTANTS.MAX_MESSAGE_LENGTH}
        label={copy.message}
        placeholder={placeholders?.message}
        error={errors.message && copy.messageRequiredMessage}
        hint={messageCounter(messageLength, locale)}
        required
        multiline
        {...shared}
      />
    </>
  );
};
