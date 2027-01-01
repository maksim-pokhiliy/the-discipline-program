"use client";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { FormSuccess } from "@app/lib/components/ui";
import { useSubmitContact } from "@app/lib/hooks";
import { resolveContactCopy, SiteText, useSite } from "@app/lib/site";

import { ContactForm } from "./contact-form";

type ContactFormSectionProps = {
  form: NonNullable<ContactPageData["form"]>;
  programOptions: ContactPageData["programOptions"];
  servedLocale: LocaleCode;
};

export const ContactFormSection = ({
  form,
  programOptions,
  servedLocale,
}: ContactFormSectionProps) => {
  const { langAttribute } = useSite();
  const { submit, isPending, isSuccess, isError, reset } = useSubmitContact();
  const copy = resolveContactCopy(form, servedLocale);

  return (
    <ContentSection
      id="contact-form"
      title={isSuccess ? undefined : form.title}
      subtitle={isSuccess ? undefined : form.subtitle}
      maxWidth="md"
      surface="raised"
      lang={langAttribute(servedLocale)}
    >
      {isSuccess ? (
        <FormSuccess
          title={form.successTitle}
          message={form.successMessage}
          sendAnotherLabel={<SiteText word={copy.sendAnotherLabel} within={servedLocale} />}
          onSendAnother={reset}
        />
      ) : (
        <ContactForm
          form={form}
          copy={copy}
          programOptions={programOptions}
          servedLocale={servedLocale}
          isPending={isPending}
          hasFailed={isError}
          onSubmit={submit}
        />
      )}
    </ContentSection>
  );
};
