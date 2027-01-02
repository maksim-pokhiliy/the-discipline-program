"use client";

import CheckIcon from "@mui/icons-material/Check";
import { Button, Grid, Stack, Typography } from "@mui/material";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ServedProduct } from "@repo/contracts/cms/product";
import { formatPeriod } from "@repo/contracts/common";
import { DEFAULT_LOCALE, formatPrice } from "@repo/shared";
import { BaseModal } from "@repo/ui";

import { type ListingLabels, SiteText, useSite } from "@app/lib/site";

type ProductModalProps = {
  product: ServedProduct | null;
  labels: ListingLabels;
  sectionLocale: LocaleCode;
  open: boolean;
  onClose: () => void;
  onGetStarted?: () => void;
};

export const ProductModal = ({
  product,
  labels,
  sectionLocale,
  open,
  onClose,
  onGetStarted,
}: ProductModalProps) => {
  const { langAttribute } = useSite();

  if (!product) {
    return null;
  }

  const activePrice = product.prices.find((p) => p.isActive);
  const displayPeriod = activePrice ? formatPeriod(activePrice, DEFAULT_LOCALE) : null;
  const productLang = langAttribute(product.servedLocale, sectionLocale);

  return (
    <BaseModal
      open={open}
      onClose={onClose}
      title={
        <SiteText
          word={{ text: product.title, locale: product.servedLocale }}
          within={sectionLocale}
        />
      }
      closeLabel={labels.modalDismissLabel.text}
      lang={langAttribute(sectionLocale)}
      actions={
        <Stack direction="row" spacing={3} alignItems="center" sx={{ width: "100%" }}>
          <Button variant="text" size="large" fullWidth onClick={onClose}>
            <SiteText word={labels.modalDismissLabel} within={sectionLocale} />
          </Button>

          <Button variant="contained" size="large" fullWidth onClick={onGetStarted ?? onClose}>
            <SiteText word={labels.modalActionLabel} within={sectionLocale} />
          </Button>
        </Stack>
      }
    >
      <Stack spacing={3}>
        <Stack direction="row" alignItems="baseline" spacing={1}>
          <Typography variant="h2" component="p">
            {activePrice ? (
              formatPrice(activePrice.amountCents, activePrice.currency)
            ) : (
              <SiteText word={labels.freeLabel} within={sectionLocale} />
            )}
          </Typography>

          {displayPeriod && (
            <Typography variant="h4" color="text.secondary">
              /{displayPeriod}
            </Typography>
          )}
        </Stack>

        <Typography variant="h5" color="text.secondary" lang={productLang}>
          {product.description}
        </Typography>

        {product.features.length > 0 && (
          <Grid container spacing={0.2} lang={productLang}>
            {product.features.map((feature) => (
              <Grid
                key={feature}
                size={{ xs: 12, sm: 6 }}
                sx={(theme) => ({ backgroundColor: theme.palette.background.paper })}
              >
                <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 2 }}>
                  <CheckIcon color="primary" fontSize="small" />
                  <Typography>{feature}</Typography>
                </Stack>
              </Grid>
            ))}
          </Grid>
        )}
      </Stack>
    </BaseModal>
  );
};
