import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    globalSetup: ["./tests/setup.ts"],
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL || "file:./test.db", APP_TIME_ZONE: "America/Toronto", AI_API_KEY: "", CONFIRMATION_WEBHOOK_URL: "", TWILIO_AUTH_TOKEN: "" },
    fileParallelism: false,
  },
});
