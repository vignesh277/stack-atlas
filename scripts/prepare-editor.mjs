import { cp, mkdir, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const source = new URL(
  "../node_modules/monaco-editor/min/vs/",
  import.meta.url,
);
const dest = new URL("../public/editor/vs/", import.meta.url);
try {
  await access(new URL("loader.js", source));
} catch {
  console.log(
    "Using the lightweight code editor. Install monaco-editor@0.52.2 to enable Monaco.",
  );
  process.exit(0);
}
await mkdir(dest, { recursive: true });
await cp(fileURLToPath(source), fileURLToPath(dest), { recursive: true });
await cp(new URL("../../LICENSE", source), new URL("../LICENSE", dest));
const { writeFile } = await import("node:fs/promises");
await writeFile(
  new URL("../public/runtime/editor-config.json", import.meta.url),
  '{"monaco":true}\n',
);
