import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const available = (name) => {
  try {
    return require.resolve(name);
  } catch {
    return false;
  }
};
const tailwind = available("tailwindcss");
export default defineConfig({
  base: "./",
  resolve: {
    alias: {
      "virtual:atlas-canvas": fileURLToPath(
        new URL(
          available("@xyflow/react")
            ? "./src/FlowCanvas.tsx"
            : "./src/NativeCanvas.tsx",
          import.meta.url,
        ),
      ),
    },
  },
  css: {
    postcss: {
      plugins: tailwind
        ? [
            require("tailwindcss")({
              content: ["./src/**/*.{tsx,ts}"],
              corePlugins: { preflight: false },
            }),
          ]
        : [
            {
              postcssPlugin: "offline-css",
              AtRule: { tailwind: (rule) => rule.remove() },
            },
          ],
    },
  },
  build: {
    rolldownOptions: { output: { codeSplitting: false } },
    assetsInlineLimit: 0,
  },
});
