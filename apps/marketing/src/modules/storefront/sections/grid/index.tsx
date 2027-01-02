"use client";

import { Grid } from "@mui/material";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  PAGE_SLUG_PATH_MAP,
  PageSlug,
  type StorefrontProgramsPageData,
} from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { LeadFormModal, ProductCard, ProductModal } from "@app/lib/components/ui";
import { useProductModal } from "@app/lib/hooks";
import { resolveListingLabels, useSite } from "@app/lib/site";

type StorefrontProgramsGridSectionProps = {
  grid: NonNullable<StorefrontProgramsPageData["grid"]>;
  servedLocale: LocaleCode;
  productsList: StorefrontProgramsPageData["productsList"];
};

export const StorefrontProgramsGridSection = ({
  grid,
  servedLocale,
  productsList,
}: StorefrontProgramsGridSectionProps) => {
  const { langAttribute } = useSite();
  const modal = useProductModal({
    products: productsList,
    basePath: PAGE_SLUG_PATH_MAP[PageSlug.STOREFRONT],
  });
  const labels = resolveListingLabels(grid, servedLocale);

  return (
    <ContentSection
      lang={langAttribute(servedLocale)}
      id="programs"
      title={grid.title}
      subtitle={grid.subtitle}
    >
      <Grid container spacing={4}>
        {productsList.map((product) => (
          <Grid key={product.id} size={{ xs: 12, sm: 6, md: 4 }}>
            <ProductCard
              product={product}
              labels={labels}
              sectionLocale={servedLocale}
              onAction={() => modal.open(product)}
              cardVariant="outlined"
            />
          </Grid>
        ))}
      </Grid>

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
