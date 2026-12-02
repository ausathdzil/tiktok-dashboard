import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["node_modules", ".next", "uts-gate-d"],
    env: {
      NODE_ENV: "test",
      LOG_LEVEL: "error",
      DATABASE_URL: "postgresql://test:test@localhost:5432/test",
      TIKTOK_USERNAME: "test_channel",
      CRON_SECRET: "test_cron_secret_at_least_32_characters_long",
      REFRESH_SECRET: "test_refresh_secret_at_least_32_characters_long",
      NEXTAUTH_SECRET: "test_nextauth_secret_at_least_32_characters_long",
    },
  },
});
