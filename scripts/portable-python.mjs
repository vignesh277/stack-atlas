import { readFile } from "node:fs/promises";

// Inject the resulting JavaScript into the standalone HTML before the app starts.
// Compiling WebAssembly and decompressing its library are deferred until the first run.
export async function portablePythonScript() {
  const folder = new URL("../public/runtime/", import.meta.url);
  const [host, worker, wasm, library] = await Promise.all([
    readFile(new URL("python-host.mjs", folder), "utf8"),
    readFile(new URL("exercise-worker.mjs", folder), "utf8"),
    readFile(new URL("python.wasm.gz", folder)),
    readFile(new URL("stdlib.zip.gz", folder)),
  ]);
  const loader = `const dataFiles = ${JSON.stringify({ "python.wasm.gz": wasm.toString("base64"), "stdlib.zip.gz": library.toString("base64") })}
async function unpack(name) {
  const compressed = Uint8Array.from(atob(dataFiles[name]), c => c.charCodeAt(0))
  const inflated = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(inflated).arrayBuffer())
}`;
  const bundle =
    host.replace(
      "export async function executePython",
      "async function executePython",
    ) +
    "\n" +
    loader +
    "\n" +
    worker.slice(worker.indexOf("self.onmessage"));
  return (
    "window.stackAtlasPythonWorker = " +
    JSON.stringify(bundle).replaceAll("<", "\\u003c") +
    ";"
  );
}
