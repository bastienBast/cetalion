import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts", "supabase/functions/**/*.test.ts"],
    setupFiles: ["src/test-setup.ts"],
    mockReset: true,
    env: { VITE_SUPABASE_URL: "http://test.invalid", VITE_SUPABASE_PUBLISHABLE_KEY: "test" },
  },
});
