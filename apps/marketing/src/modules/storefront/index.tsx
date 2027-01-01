import { type LocaleCode } from "@repo/contracts/cms/locale";
import { PageSlug, type StorefrontProgramsPageData } from "@repo/contracts/cms/pages";
import { SuspenseWrapper } from "@repo/ui";

import { StructuredData } from "@app/lib/components/seo";
import { FullscreenSection, PageCTASection } from "@app/lib/components/ui";
import { sitePageUrl } from "@app/lib/seo";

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
        backgroundImage={data.hero.backgroundImage}
        title={data.hero.title}
        subtitle={data.hero.subtitle}
        buttonText={data.hero.buttonText}
        buttonHref={data.hero.buttonHref}
        priority
      />
    )}

    {data.grid && (
      <SuspenseWrapper>
        <StorefrontProgramsGridSection grid={data.grid} productsList={data.productsList} />
      </SuspenseWrapper>
    )}

    {data.cta && (
      <PageCTASection
        id="storefront-cta"
        title={data.cta.title}
        subtitle={data.cta.subtitle}
        buttonText={data.cta.buttonText}
        buttonHref={data.cta.buttonHref}
      />
    )}
  </>
);
