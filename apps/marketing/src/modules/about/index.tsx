import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type AboutPageData } from "@repo/contracts/cms/pages";

import { FullscreenSection, PageCTASection } from "@app/lib/components/ui";
import { sectionLang } from "@app/lib/site";

import { AboutCredentialsSection, AboutJourneySection, AboutPersonalSection } from "./sections";

type AboutPageContentProps = {
  data: AboutPageData;
  locale: LocaleCode;
};

export const AboutPageContent = ({ data, locale }: AboutPageContentProps) => (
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

    {data.journey && (
      <AboutJourneySection
        journey={data.journey}
        lang={sectionLang(data.servedLocales.journey, locale)}
      />
    )}
    {data.credentials && (
      <AboutCredentialsSection
        credentials={data.credentials}
        lang={sectionLang(data.servedLocales.credentials, locale)}
      />
    )}
    {data.personal && (
      <AboutPersonalSection
        personal={data.personal}
        lang={sectionLang(data.servedLocales.personal, locale)}
      />
    )}

    {data.cta && (
      <PageCTASection
        lang={sectionLang(data.servedLocales.cta, locale)}
        id="about-cta"
        title={data.cta.title}
        subtitle={data.cta.subtitle}
        buttonText={data.cta.buttonText}
        buttonHref={data.cta.buttonHref}
      />
    )}
  </>
);
