// Produce a single file that also works offline under file://.
import { readFileSync, writeFileSync } from "node:fs";
import { portablePythonScript } from "./portable-python.mjs";
const scriptText = (code) => code.replace(/<\/script/gi, "<\\/script");
const runtime = await portablePythonScript();
let html = readFileSync("dist/index.html", "utf8");
const katexCss = readFileSync("public/vendor/katex.min.css", "utf8").replace(
  /url\(fonts\/([^()]+\.woff2)\) format\("woff2"\),url\([^)]+\) format\("woff"\),url\([^)]+\) format\("truetype"\)/g,
  (_, font) =>
    "url(data:font/woff2;base64," +
    readFileSync("public/vendor/fonts/" + font).toString("base64") +
    ') format("woff2")',
);
html = html.replace(
  /<link rel="stylesheet" href="\.\/vendor\/katex.min.css">/,
  () => "<style>" + katexCss + "</style>",
);
const tools = ["mermaid", "katex"]
  .map(
    (name) =>
      '<script type="text/plain" id="vendor-' +
      name +
      '">' +
      scriptText(readFileSync("public/vendor/" + name + ".min.js", "utf8")) +
      "</script>",
  )
  .join("");
html = html.replace(
  /<script type="module" crossorigin src="([^"]+)"><\/script>/g,
  (_, src) =>
    tools +
    "<script>" +
    runtime +
    '</script><script type="module">' +
    scriptText(readFileSync("dist/" + src, "utf8")) +
    "</script>",
);
html = html.replace(
  /<link rel="stylesheet" crossorigin href="([^"]+)">/g,
  (_, src) => "<style>" + readFileSync("dist/" + src, "utf8") + "</style>",
);
writeFileSync("dist/course.html", html);
