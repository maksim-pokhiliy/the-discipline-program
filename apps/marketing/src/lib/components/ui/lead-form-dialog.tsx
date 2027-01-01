"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import {
  type CreateLeadSubmissionRequest,
  createLeadSubmissionSchema,
} from "@repo/contracts/cms/contact";
import { type ServedProduct } from "@repo/contracts/cms/product";
import { BaseModal } from "@repo/ui";

import { useSubmitLead } from "@app/lib/hooks";
import { type LocalizedText, SiteText, useSite } from "@app/lib/site";

import { FormSuccess } from "./form-success";
import { LeadForm } from "./lead-form";

type LeadFormDialogProps = {
  product: ServedProduct;
  dismissLabel: LocalizedText;
  open: boolean;
  onClose: () => void;
};

export const LeadFormDialog = ({ product, dismissLabel, open, onClose }: LeadFormDialogProps) => {
  const { chrome, langAttribute } = useSite();
  const { locale, words } = chrome.leadForm;
  const form = useForm<CreateLeadSubmissionRequest>({
    resolver: zodResolver(createLeadSubmissionSchema, undefined, { raw: true }),
    defaultValues: { name: "", contact: "", program: product.slug, message: "" },
    mode: "onTouched",
  });
  const { submit, reset, isPending, isSuccess, isError } = useSubmitLead();

  if (!open) {
    return null;
  }

  return (
    <BaseModal
      open
      onClose={onClose}
      title={<SiteText word={words.title} within={locale} />}
      closeLabel={dismissLabel.text}
      lang={langAttribute(locale)}
    >
      {isSuccess ? (
        <FormSuccess
          title={<SiteText word={words.successTitle} within={locale} />}
          message={<SiteText word={words.successMessage} within={locale} />}
          sendAnotherLabel={<SiteText word={words.sendAnotherLabel} within={locale} />}
          onSendAnother={reset}
        />
      ) : (
        <LeadForm
          form={form}
          product={product}
          isPending={isPending}
          hasFailed={isError}
          onSubmit={(data) => submit(data, () => form.reset())}
        />
      )}
    </BaseModal>
  );
};
