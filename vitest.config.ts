import { defineConfig } from "vitest/config";

// For a run from this folder. Each workspace keeps its own configuration.
export default defineConfig({
  test: { projects: ["server", "frontend"] },
});
