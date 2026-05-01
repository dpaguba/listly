import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  const apiPort = loadEnv(mode, root, "LISTLY_").LISTLY_PORT || "4310";
  return {
    plugins: [react()],
    clearScreen: false,
    server: {
      host: "127.0.0.1",
      // The server accepts this origin during development, see server/src/index.ts.
      port: 5183,
      strictPort: true,
      proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true } },
    },
    build: {
      target: "es2022",
    },
    test: {
      environment: "jsdom",
      globals: true,
      setupFiles: ["./src/test-setup.ts"],
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    },
  };
});
