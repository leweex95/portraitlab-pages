import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "/portraitlab-pages/",
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
    clearMocks: true,
  },
});
