import { beforeEach, vi } from "vitest";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

process.env.DATABASE_URL =
  process.env.DATABASE_URL || "mysql://test:test@localhost:3306/confo_test";
process.env.AUTH_SECRET =
  process.env.AUTH_SECRET || "vitest-secret-key-at-least-32-characters-long";

beforeEach(() => {
  resetMemoryRateLimitsForTests();
  vi.restoreAllMocks();
});
