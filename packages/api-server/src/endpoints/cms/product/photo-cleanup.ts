import { defaultMonitoring } from "../../../infrastructure/monitoring";

export type DeleteImage = (url: string) => Promise<unknown>;

export const reportUndeletedImage = (
  error: unknown,
  imageUrl: string,
  tags: Record<string, string>,
): void => {
  defaultMonitoring.captureException(error, { level: "warning", tags, extra: { imageUrl } });
};

export const deleteDroppedPhoto = async (
  deleteImage: DeleteImage,
  productId: string,
  previous: string | null,
  next: string | null | undefined,
): Promise<void> => {
  if (previous === null || next === undefined || next === previous) {
    return;
  }

  try {
    await deleteImage(previous);
  } catch (error) {
    reportUndeletedImage(error, previous, { area: "cms.product.photo", productId });
  }
};
