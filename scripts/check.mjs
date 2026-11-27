import ts from "typescript";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, ".");
let files = parsed.fileNames;
try {
  require.resolve("@xyflow/react");
} catch {
  files = files.filter((f) => !f.endsWith("FlowCanvas.tsx"));
}
const errors = ts.getPreEmitDiagnostics(
  ts.createProgram(files, parsed.options),
);
if (errors.length) {
  console.error(
    ts.formatDiagnosticsWithColorAndContext(errors, {
      getCurrentDirectory: ts.sys.getCurrentDirectory,
      getNewLine: () => "\n",
      getCanonicalFileName: (x) => x,
    }),
  );
  process.exitCode = 1;
}
