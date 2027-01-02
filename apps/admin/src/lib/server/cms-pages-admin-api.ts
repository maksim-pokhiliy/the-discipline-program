import { createCmsPagesAdminApi } from "@repo/api-server/cms";
import { storageUploadAdminApi } from "@repo/api-server/storage";

export const cmsPagesAdminApi = createCmsPagesAdminApi({
  deleteImage: storageUploadAdminApi.deleteImage,
});
