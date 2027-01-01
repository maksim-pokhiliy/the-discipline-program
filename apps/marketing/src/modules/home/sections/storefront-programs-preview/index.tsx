"use client";

import { Button, Grid, Stack } from "@mui/material";
import Link from "next/link";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { type HomePageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { LeadFormModal, ProductCard, ProductModal } from "@app/lib/components/ui";
import { useProductModal } from "@app/lib/hooks";
import { type ListingLabels } from "@app/lib/site";

type HomeProgramsPreviewProps = {
  programs: NonNullable<HomePageData["storefront"]>;
  productsList: HomePageData["productsList"];
};

export const HomeStorefrontProgramsPreview = ({
  programs,
  productsList,
}: HomeProgramsPreviewProps) => {
  const previewProducts = productsList.slice(0, 3);
  const modal = useProductModal({ products: previewProducts, basePath: "/" });
  const labels: ListingLabels = {
    freeLabel: { text: programs.freeLabel ?? "Free", locale: DEFAULT_LOCALE_CODE },
    cardActionLabel: {
      text: programs.cardActionLabel ?? "Learn more",
      locale: DEFAULT_LOCALE_CODE,
    },
    modalDismissLabel: { text: programs.modalDismissLabel ?? "Close", locale: DEFAULT_LOCALE_CODE },
    modalActionLabel: {
      text: programs.modalActionLabel ?? "Get started",
      locale: DEFAULT_LOCALE_CODE,
    },
  };

  return (
    <ContentSection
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
              sectionLocale={DEFAULT_LOCALE_CODE}
              onAction={() => modal.open(product)}
            />
          </Grid>
        ))}
      </Grid>

      <Stack alignItems="center" sx={{ mt: 10 }}>
        {programs.buttonHref !== undefined && programs.buttonText !== undefined && (
          <Button component={Link} href={programs.buttonHref} size="large">
            {programs.buttonText}
          </Button>
        )}
      </Stack>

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
