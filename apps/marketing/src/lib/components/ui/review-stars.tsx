"use client";

import { Rating } from "@mui/material";

const MAX_STARS = 5;

type ReviewStarsProps = {
  rating: number;
};

export const ReviewStars = ({ rating }: ReviewStarsProps) => (
  <Rating
    value={rating}
    max={MAX_STARS}
    readOnly
    size="small"
    getLabelText={(value) => `${value} / ${MAX_STARS}`}
  />
);
