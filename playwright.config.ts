import { defineConfig } from "@playwright/test";
export default defineConfig({
  workers:1,timeout:18000,
  testDir: "tests/browser",
  use: {
    baseURL: "http://127.0.0.1:3493",
    channel: process.env.CI ? undefined : "chrome",
  },
  globalSetup: "./tests/start-server.ts",
});