import { Box, Divider, Grid, Stack, Typography } from "@mui/material";

import { type AboutPageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

type AboutJourneySectionProps = {
  journey: NonNullable<AboutPageData["journey"]>;
  lang?: string | undefined;
};

export const AboutJourneySection = ({ journey, lang }: AboutJourneySectionProps) => {
  return (
    <ContentSection lang={lang} id="journey" title={journey.title} subtitle={journey.subtitle}>
      <Box sx={{ position: "relative" }}>
        <Divider
          sx={{
            position: "absolute",
            left: { xs: 2.5, md: "50%" },
            top: 0,
            bottom: 0,
            borderColor: "primary.main",
            borderWidth: 2,
            transform: { md: "translateX(-50%)" },
          }}
        />

        <Stack spacing={6}>
          {(journey.timeline ?? []).map((item, index) => (
            <Grid container key={item.id ?? index} alignItems="center">
              <Grid size={{ xs: 12, md: 6 }} order={{ xs: 2, md: index % 2 === 0 ? 1 : 2 }}>
                <Box
                  sx={{
                    pl: { xs: 6, md: index % 2 === 0 ? 0 : 4 },
                    pr: { xs: 0, md: index % 2 === 0 ? 4 : 0 },
                    textAlign: { xs: "left", md: index % 2 === 0 ? "right" : "left" },
                  }}
                >
                  <Stack spacing={2}>
                    <Typography variant="h4" color="primary">
                      {item.year}
                    </Typography>

                    <Typography variant="h2">{item.title}</Typography>

                    <Typography variant="h5" color="text.secondary">
                      {item.description}
                    </Typography>
                  </Stack>
                </Box>
              </Grid>

              <Grid size={{ xs: 12, md: 6 }} order={{ xs: 1, md: index % 2 === 0 ? 2 : 1 }} />
            </Grid>
          ))}
        </Stack>
      </Box>
    </ContentSection>
  );
};
