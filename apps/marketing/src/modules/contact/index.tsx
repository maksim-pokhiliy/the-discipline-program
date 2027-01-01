import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";

import { FullscreenSection } from "@app/lib/components/ui";
import { sectionLang } from "@app/lib/site";

import { ContactFormSection } from "./sections";

type ContactPageContentProps = {
  data: ContactPageData;
  locale: LocaleCode;
};

export const ContactPageContent = ({ data, locale }: ContactPageContentProps) => (
  <>
    {data.hero && (
      <FullscreenSection
        lang={sectionLang(data.servedLocales.hero, locale)}
        backgroundImage={data.hero.backgroundImage}
        title={data.hero.title}
        subtitle={data.hero.subtitle}
        buttonText={data.hero.buttonText}
        buttonHref={data.hero.buttonHref}
        priority
      />
    )}

    {data.form && (
      <ContactFormSection
        form={data.form}
        programOptions={data.programOptions}
        servedLocale={data.servedLocales.form ?? DEFAULT_LOCALE_CODE}
      />
    )}
  </>
);
