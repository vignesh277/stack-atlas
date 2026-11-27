import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { executePython } from "../public/runtime/python-host.mjs";
import { exercises, withChecks } from "../src/exercises.ts";

import { advanced } from "../src/course/catalog.ts";
const wasm = gunzipSync(
  readFileSync(new URL("../public/runtime/python.wasm.gz", import.meta.url)),
);
const library = gunzipSync(
  readFileSync(new URL("../public/runtime/stdlib.zip.gz", import.meta.url)),
);

for (const exercise of [...exercises, ...advanced.map((u) => u.exercise)]) {
  test(exercise.title, async () => {
    let output = "";
    const result = await executePython(
      wasm,
      library,
      withChecks(exercise.solution, exercise),
      (text: string) => (output += text),
    );
    assert.equal(result, 0, output);
    assert.ok(
      output.includes(
        exercise.checks.length +
          "/" +
          exercise.checks.length +
          " checks passed",
      ),
    );
    const attempt = await executePython(
      wasm,
      library,
      withChecks(exercise.starter, exercise),
      () => {},
    );
    assert.equal(
      attempt,
      1,
      "Incomplete starter must produce actionable failures",
    );
  });
}
