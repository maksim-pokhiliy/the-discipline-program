import { Avatar, Card, CardContent, Grid, Stack, Typography } from "@mui/material";

import { type HomePageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

import { ReviewStars } from "@app/lib/components/ui";

type HomeReviewsSectionProps = {
  reviews: NonNullable<HomePageData["reviews"]>;
  reviewsList: HomePageData["reviewsList"];
  lang?: string | undefined;
};

export const HomeReviewsSection = ({ reviews, reviewsList, lang }: HomeReviewsSectionProps) => {
  return (
    <ContentSection lang={lang} id="reviews" title={reviews.title} subtitle={reviews.subtitle}>
      <Grid container spacing={4}>
        {reviewsList.map((review) => (
          <Grid key={review.id} size={{ xs: 12, md: 4 }}>
            <Card>
              <CardContent>
                <Stack spacing={4} sx={{ height: "100%" }}>
                  <Stack spacing={2} sx={{ height: "100%" }}>
                    <ReviewStars rating={review.rating} />

                    <Typography
                      variant="body1"
                      sx={{
                        fontStyle: "italic",
                        flexGrow: 1,
                      }}
                    >
                      &quot;{review.text}&quot;
                    </Typography>
                  </Stack>

                  <Stack direction="row" spacing={2} alignItems="center">
                    <Avatar src={review.authorAvatar ?? ""} alt={review.authorName} />

                    <Stack spacing={0.5}>
                      <Typography variant="body2">{review.authorName}</Typography>

                      <Typography variant="caption" color="text.secondary">
                        {review.authorRole}
                      </Typography>
                    </Stack>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    </ContentSection>
  );
};
