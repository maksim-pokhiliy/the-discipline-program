import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { type HomePageData, PageSlug } from "@repo/contracts/cms/pages";

import { StructuredData } from "@app/lib/components/seo";
import { FullscreenSection, GridSuspense, PageCTASection } from "@app/lib/components/ui";
import { sitePageUrl } from "@app/lib/seo";
import { sectionLang } from "@app/lib/site";

import { HomeFeaturesSection, HomeStorefrontProgramsPreview, HomeReviewsSection } from "./sections";

type HomePageContentProps = {
  data: HomePageData;
  locale: LocaleCode;
};

export const HomePageContent = ({ data, locale }: HomePageContentProps) => (
  <>
    <StructuredData type="person" />
    <StructuredData
      type="storefront"
      data={{ products: data.productsList, url: sitePageUrl(PageSlug.STOREFRONT, locale) }}
    />
    <StructuredData type="reviews" data={{ reviews: data.reviewsList }} />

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

    {data.whyChoose && (
      <HomeFeaturesSection
        whyChoose={data.whyChoose}
        lang={sectionLang(data.servedLocales.whyChoose, locale)}
      />
    )}

    {data.storefront && (
      <GridSuspense>
        <HomeStorefrontProgramsPreview
          programs={data.storefront}
          servedLocale={data.servedLocales.storefront ?? DEFAULT_LOCALE_CODE}
          productsList={data.productsList}
        />
      </GridSuspense>
    )}

    {data.reviews && (
      <HomeReviewsSection
        reviews={data.reviews}
        reviewsList={data.reviewsList}
        lang={sectionLang(data.servedLocales.reviews, locale)}
      />
    )}

    {data.contact && (
      <PageCTASection
        lang={sectionLang(data.servedLocales.contact, locale)}
        id="home-cta"
        title={data.contact.title}
        subtitle={data.contact.subtitle}
        buttonText={data.contact.buttonText}
        buttonHref={data.contact.buttonHref}
      />
    )}
  </>
);
