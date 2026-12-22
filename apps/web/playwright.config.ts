import { defineConfig, devices } from "@playwright/test";

/** Runs against the whole stack: `make up` and `make seed` first. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_URL ?? "http://localhost:8000",
    ...devices["Desktop Chrome"],
  },
});
