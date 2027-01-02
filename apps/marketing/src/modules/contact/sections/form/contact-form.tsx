"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Stack } from "@mui/material";
import { useForm, useWatch } from "react-hook-form";

import {
  type CreateContactSubmissionRequest,
  createContactSubmissionSchema,
} from "@repo/contracts/cms/contact";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";

import { FormError, FormSubmitButton } from "@app/lib/components/ui";
import { type ContactCopy, SiteText, useSite } from "@app/lib/site";

import { ContactFields } from "./contact-fields";

type ContactFormProps = {
  form: NonNullable<ContactPageData["form"]>;
  copy: ContactCopy;
  programOptions: ContactPageData["programOptions"];
  servedLocale: LocaleCode;
  isPending: boolean;
  hasFailed: boolean;
  onSubmit: (data: CreateContactSubmissionRequest) => void;
};

export const ContactForm = ({
  form,
  copy,
  programOptions,
  servedLocale,
  isPending,
  hasFailed,
  onSubmit,
}: ContactFormProps) => {
  const fallbackError = useSite().chrome.leadForm.words.errorMessage;
  const { control, register, handleSubmit, formState } = useForm<CreateContactSubmissionRequest>({
    resolver: zodResolver(createContactSubmissionSchema, undefined, { raw: true }),
    defaultValues: { name: "", contact: "", program: "", message: "" },
    mode: "onTouched",
  });
  const { errors, isValid } = formState;
  const message = useWatch({ control, name: "message" });
  const failure = form.errorMessage?.trim()
    ? { text: form.errorMessage, locale: servedLocale }
    : fallbackError;

  return (
    <Stack component="form" onSubmit={handleSubmit((data) => onSubmit(data))} spacing={3}>
      {hasFailed && (
        <FormError>
          <SiteText word={failure} within={servedLocale} />
        </FormError>
      )}

      <ContactFields
        register={register}
        errors={errors}
        messageLength={message.length}
        copy={copy}
        placeholders={form.fieldPlaceholders}
        programOptions={programOptions}
        servedLocale={servedLocale}
        disabled={isPending}
      />

      <FormSubmitButton
        label={form.submitLabel}
        sendingLabel={form.sendingLabel}
        isValid={isValid}
        isPending={isPending}
      />
    </Stack>
  );
};
