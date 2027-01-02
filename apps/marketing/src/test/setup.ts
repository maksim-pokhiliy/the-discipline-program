import "@testing-library/jest-dom/vitest";

import { vi } from "vitest";

vi.mock("next/headers", async () => (await import("./cookies")).buildNextHeadersMock());
