import VerifiedOutlinedIcon from "@mui/icons-material/VerifiedOutlined";
import { Grid } from "@mui/material";

import { type AboutPageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { FeatureCard } from "@app/lib/components/ui";

type AboutCredentialsSectionProps = {
  credentials: NonNullable<AboutPageData["credentials"]>;
  lang?: string | undefined;
};

export const AboutCredentialsSection = ({ credentials, lang }: AboutCredentialsSectionProps) => {
  return (
    <ContentSection
      lang={lang}
      id="credentials"
      title={credentials.title}
      subtitle={credentials.subtitle}
      surface="raised"
    >
      <Grid container spacing={6}>
        {(credentials.items ?? []).map((item, index) => (
          <Grid key={item.id ?? index} size={{ xs: 12, sm: 6, md: 4 }}>
            <FeatureCard
              icon={VerifiedOutlinedIcon}
              title={item.title ?? ""}
              description={item.description ?? ""}
            />
          </Grid>
        ))}
      </Grid>
    </ContentSection>
  );
};
