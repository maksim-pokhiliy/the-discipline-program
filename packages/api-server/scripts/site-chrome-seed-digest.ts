import { contentHash } from "../src/utils/hash";

import { shortPlanDigest } from "./script-target-guard";
import { type ChromeSeedPlan, type StoredSection } from "./site-chrome-seed-plan";
import { SEED_LANGUAGE } from "./site-chrome-seed-words";

const ABSENT_ROW = "absent";

export const storedHashOf = (row: StoredSection | null): string =>
  row === null ? ABSENT_ROW : contentHash({ data: row.data, isActive: row.isActive });

export const chromeSeedDigest = (plan: ChromeSeedPlan): string =>
  shortPlanDigest({
    createdLanguage: plan.language === "create" ? SEED_LANGUAGE : null,
    isLanguageEnabled: plan.isLanguageEnabled,
    sections: plan.sections.map(({ address, storedHash, payload }) => ({
      address,
      storedHash,
      payload,
    })),
  });
