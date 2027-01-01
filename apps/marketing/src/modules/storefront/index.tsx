import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { PageSlug, type StorefrontProgramsPageData } from "@repo/contracts/cms/pages";

import { StructuredData } from "@app/lib/components/seo";
import { FullscreenSection, GridSuspense, PageCTASection } from "@app/lib/components/ui";
import { sitePageUrl } from "@app/lib/seo";
import { sectionLang } from "@app/lib/site";

import { StorefrontProgramsGridSection } from "./sections";

type StorefrontProgramsPageContentProps = {
  data: StorefrontProgramsPageData;
  locale: LocaleCode;
};

export const StorefrontProgramsPageContent = ({
  data,
  locale,
}: StorefrontProgramsPageContentProps) => (
  <>
    <StructuredData
      type="storefront"
      data={{ products: data.productsList, url: sitePageUrl(PageSlug.STOREFRONT, locale) }}
    />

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

    {data.grid && (
      <GridSuspense>
        <StorefrontProgramsGridSection
          grid={data.grid}
          servedLocale={data.servedLocales.grid ?? DEFAULT_LOCALE_CODE}
          productsList={data.productsList}
        />
      </GridSuspense>
    )}

    {data.cta && (
      <PageCTASection
        lang={sectionLang(data.servedLocales.cta, locale)}
        id="storefront-cta"
        title={data.cta.title}
        subtitle={data.cta.subtitle}
        buttonText={data.cta.buttonText}
        buttonHref={data.cta.buttonHref}
      />
    )}
  </>
);
