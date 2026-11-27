import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import React from "react";
import { renderToString } from "react-dom/server";
import { lessons, unitFor } from "../src/course/catalog.ts";
test("every lesson renders its 12 sections and runnable exercise without book references", async () => {
  const cache = resolve("node_modules/.cache");
  await mkdir(cache, { recursive: true });
  const temp = await mkdtemp(cache + "/atlas-");
  try {
    const out = await build({
      logLevel: "error",
      build: { ssr: "src/App.tsx", write: false, copyPublicDir: false },
    });
    const code = (Array.isArray(out) ? out[0] : out).output.find(
      (f) => f.type === "chunk" && f.isEntry,
    );
    const entry = temp + "/App.mjs";
    await writeFile(entry, code.code);
    globalThis.window = {};
    globalThis.location = { hash: "" };
    const { default: App } = await import(pathToFileURL(entry).href);
    for (const l of lessons) {
      location.hash = "#/lesson/" + l.slug;
      const html = renderToString(React.createElement(App));
      for (const id of [
        "overview",
        "purpose",
        "architecture",
        "execution",
        "internal",
        "lab",
        "production",
        "failures",
        "tradeoffs",
        "implementation",
        "quiz",
        "summary",
      ])
        assert(html.includes('id="' + id + '"'), l.slug + " lacks " + id);
      assert(!/Book references|Reading shelf|Chapter coverage|id="references"/.test(html), l.slug);
      const supplement = unitFor(l.slug)?.supplement;
      if (supplement) assert(html.includes(supplement[1]), l.slug);
      assert(html.includes("Python exercise source"));
      assert(html.includes("Play trace"));
      assert.equal(html.includes("Compare normal execution with"), Boolean(unitFor(l.slug)), l.slug);
      if (["case-chat", "case-notification", "case-autocomplete", "case-file-storage"].includes(l.slug)) {
        assert(html.includes("45-minute interview mock"), l.slug);
        assert(html.includes("Time remaining"), l.slug);
      }
      if (l.slug === "catalog-reliability-project") {
        assert(html.includes('download="create-reliability-lab.py"'));
      }
    }
    location.hash = "#/playground";
    assert(
      renderToString(React.createElement(App)).includes(
        "Evaluate architecture",
      ),
    );
    location.hash = "#/coverage";
    const legacyCoverage = renderToString(React.createElement(App));
    assert(legacyCoverage.includes('id="overview"'));
    assert(!legacyCoverage.includes("Chapter coverage"));
    location.hash = "#/missing";
    assert(
      renderToString(React.createElement(App)).includes("Lesson unavailable"),
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
