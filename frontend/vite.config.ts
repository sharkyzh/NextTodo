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

export default defineConfig(({ mode }) => ({
  ...(mode === "docs" && {
    root: path.resolve(__dirname, "help"),
    base: "./",
    publicDir: path.resolve(__dirname, "public"),
  }),
  define: {
    "import.meta.env.VITE_APP_VERSION": JSON.stringify(version),
    __NEXTTODO_CHANGELOG__: readFileSync(path.resolve(__dirname, "../Deploy/dist/changelog.json"), "utf8"),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "nexttodo-licenses",
      apply: "build",
      generateBundle() {
        // Keep notices readable on static hosts and out of the JavaScript bundles.
        const read = (name: string) => readFileSync(path.resolve(__dirname, "..", name), "utf8");
        for (const name of ["LICENSE", "NOTICE"]) {
          this.emitFile({ type: "asset", fileName: `licenses/${name}.txt`, source: read(name) });
        }
        this.emitFile({
          type: "asset",
          fileName: "licenses/THIRD_PARTY_NOTICES.txt",
          source: [read("THIRD_PARTY_NOTICES.frontend.txt"), read("THIRD_PARTY_NOTICES.backend.txt")].join("\n\n"),
        });
      },
    },
  ],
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
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/*.admin-init.txt"],
    },
    proxy: {
      "^/(?:api(?:/|\\?|$)|\\.well-known/oauth-(?:authorization-server|protected-resource(?:/api/mcp)?)(?:\\?|$))": {
        target: "http://localhost:15190",
        changeOrigin: true,
      },
    },
  },
  build: {
    ...(mode === "docs" && { outDir: path.resolve(__dirname, "dist-docs") }),
    rollupOptions: {
      input: {
        ...(mode !== "docs" && { app: path.resolve(__dirname, "index.html") }),
        help: path.resolve(__dirname, "help/index.html"),
      },
      output: mode === "docs" ? {} : {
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
}));
