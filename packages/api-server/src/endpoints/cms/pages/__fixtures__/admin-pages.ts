import { vi } from "vitest";

import { createCmsPagesAdminApi } from "../admin";

export const cmsPagesAdminApi = createCmsPagesAdminApi({ deleteImage: vi.fn() });
