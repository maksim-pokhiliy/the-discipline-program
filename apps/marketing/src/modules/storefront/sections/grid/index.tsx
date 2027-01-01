"use client";

import { Grid } from "@mui/material";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { type StorefrontProgramsPageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { LeadFormModal, ProductCard, ProductModal } from "@app/lib/components/ui";
import { useProductModal } from "@app/lib/hooks";
import { type ListingLabels } from "@app/lib/site";

type StorefrontProgramsGridSectionProps = {
  grid: NonNullable<StorefrontProgramsPageData["grid"]>;
  productsList: StorefrontProgramsPageData["productsList"];
};

export const StorefrontProgramsGridSection = ({
  grid,
  productsList,
}: StorefrontProgramsGridSectionProps) => {
  const modal = useProductModal({ products: productsList, basePath: "/storefront" });
  const labels: ListingLabels = {
    freeLabel: { text: grid.freeLabel ?? "Free", locale: DEFAULT_LOCALE_CODE },
    cardActionLabel: { text: "Learn More", locale: DEFAULT_LOCALE_CODE },
    modalDismissLabel: { text: grid.modalDismissLabel ?? "Close", locale: DEFAULT_LOCALE_CODE },
    modalActionLabel: { text: grid.modalActionLabel ?? "Get started", locale: DEFAULT_LOCALE_CODE },
  };

  return (
    <ContentSection id="programs" title={grid.title} subtitle={grid.subtitle}>
      <Grid container spacing={4}>
        {productsList.map((product) => (
          <Grid key={product.id} size={{ xs: 12, sm: 6, md: 4 }}>
            <ProductCard
              product={product}
              labels={labels}
              sectionLocale={DEFAULT_LOCALE_CODE}
              onAction={() => modal.open(product)}
              cardVariant="outlined"
            />
          </Grid>
        ))}
      </Grid>

      <ProductModal
        product={modal.selectedProduct}
        labels={labels}
        sectionLocale={DEFAULT_LOCALE_CODE}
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
