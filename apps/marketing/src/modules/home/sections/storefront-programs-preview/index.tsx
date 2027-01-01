"use client";

import { Button, Grid, Stack } from "@mui/material";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type HomePageData, PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { LeadFormModal, ProductCard, ProductModal } from "@app/lib/components/ui";
import { useProductModal } from "@app/lib/hooks";
import { resolveListingLabels, SiteLink, useSite } from "@app/lib/site";

type HomeProgramsPreviewProps = {
  programs: NonNullable<HomePageData["storefront"]>;
  servedLocale: LocaleCode;
  productsList: HomePageData["productsList"];
};

export const HomeStorefrontProgramsPreview = ({
  programs,
  servedLocale,
  productsList,
}: HomeProgramsPreviewProps) => {
  const previewProducts = productsList.slice(0, 3);
  const { langAttribute } = useSite();
  const modal = useProductModal({
    products: previewProducts,
    basePath: PAGE_SLUG_PATH_MAP[PageSlug.HOME],
  });
  const labels = resolveListingLabels(programs, servedLocale);

  return (
    <ContentSection
      lang={langAttribute(servedLocale)}
      id="programs-preview"
      title={programs.title}
      subtitle={programs.subtitle}
      surface="raised"
    >
      <Grid container spacing={4} sx={{ alignItems: "stretch" }}>
        {previewProducts.map((product) => (
          <Grid key={product.id} size={{ xs: 12, md: 4 }}>
            <ProductCard
              product={product}
              labels={labels}
              sectionLocale={servedLocale}
              onAction={() => modal.open(product)}
            />
          </Grid>
        ))}
      </Grid>

      <Stack alignItems="center" sx={{ mt: 10 }}>
        {programs.buttonHref !== undefined && programs.buttonText !== undefined && (
          <Button component={SiteLink} href={programs.buttonHref} size="large">
            {programs.buttonText}
          </Button>
        )}
      </Stack>

      <ProductModal
        product={modal.selectedProduct}
        labels={labels}
        sectionLocale={servedLocale}
        open={modal.isOpen}
        onClose={modal.close}
        onGetStarted={() => {
          modal.close();

          if (modal.selectedProduct) {
            modal.openLead(modal.selectedProduct);
          }
        }}
      />

      <LeadFormModal
        product={modal.leadProduct}
        dismissLabel={labels.modalDismissLabel}
        open={modal.isLeadOpen}
        onClose={modal.closeLead}
      />
    </ContentSection>
  );
};
