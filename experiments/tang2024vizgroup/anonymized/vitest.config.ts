import { defineConfig } from "vitest/config";
export default defineConfig({ test: { root: ".", include: ["tests/**/*.test.ts"], env: { STATE_FILE: "/tmp/system-x-test-state.json" } } });
