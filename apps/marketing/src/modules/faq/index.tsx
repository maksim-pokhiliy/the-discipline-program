import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type FaqPageData } from "@repo/contracts/cms/pages";

import { FullscreenSection, PageCTASection } from "@app/lib/components/ui";
import { sectionLang } from "@app/lib/site";

import { FaqSection, FaqStructuredData } from "./sections";

type FaqPageContentProps = {
  data: FaqPageData;
  locale: LocaleCode;
};

export const FaqPageContent = ({ data, locale }: FaqPageContentProps) => (
  <>
    <FaqStructuredData items={data.content?.items} />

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

    {data.content && (
      <FaqSection content={data.content} lang={sectionLang(data.servedLocales.content, locale)} />
    )}

    {data.cta && (
      <PageCTASection
        lang={sectionLang(data.servedLocales.cta, locale)}
        id="faq-cta"
        title={data.cta.title}
        subtitle={data.cta.subtitle}
        buttonText={data.cta.buttonText}
        buttonHref={data.cta.buttonHref}
      />
    )}
  </>
);
