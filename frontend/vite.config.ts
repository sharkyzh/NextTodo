/// <reference types="vitest/config" />
import path from "node:path";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const version = execFileSync(process.execPath, [path.resolve(__dirname, "../Deploy/changelog.cjs")], {
  encoding: "utf8",
}).trim();

export default defineConfig({
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
    __NEXTTODO_CHANGELOG__: readFileSync(path.resolve(__dirname, "../Deploy/dist/changelog.json"), "utf8"),
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@contracts": path.resolve(__dirname, "../contracts"),
    },
  },
  server: {
    port: 15173,
    fs: {
      allow: [".."],
    },
    proxy: {
      "^/(?:api(?:/|\\?|$)|\\.well-known/oauth-(?:authorization-server|protected-resource(?:/api/mcp)?)(?:\\?|$))": {
        target: "http://localhost:15190",
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-icons": ["lucide-react"],
          "vendor-dnd": [
            "@dnd-kit/core",
            "@dnd-kit/sortable",
            "@dnd-kit/utilities",
          ],
          "vendor-markdown": ["react-markdown"],
          "vendor-ui": ["radix-ui", "cmdk", "sonner"],
          "vendor-date": ["react-day-picker", "date-fns"],
        },
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    css: true,
  },
});
