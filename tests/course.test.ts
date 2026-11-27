import assert from "node:assert/strict";
import test from "node:test";
import {
  preset,
  trace,
  defaults,
  traffic,
  catalogSucceeded,
} from "../src/model.ts";
import { lessons } from "../src/content.ts";
import { ringOwner, ringTokens, PRODUCT_COUNT } from "../src/sharding.ts";
import { defaultWorkload, simulateTraffic } from "../src/trafficSimulation.ts";
const down = (i: number, ...ids: string[]) => {
  const g = preset(i);
  g.nodes.forEach((n) => (n.up = !ids.includes(n.id)));
  return g;
};
test("all ten foundation lessons include assessments and complete cold request traces", () => {
  assert.equal(lessons.length, 10);
  assert.equal(new Set(lessons.map((l) => l.slug)).size, 10);
  lessons.forEach((l, i) => {
    assert(l.choices[l.correct] && l.objectives.length);
    assert(catalogSucceeded(trace(preset(i))));
  });
});
test("known failures drain, an undetected failure times out, loss of every app rejects", () => {
  const g = down(2, "app1");
  assert(catalogSucceeded(trace(g)));
  assert(!catalogSucceeded(trace(g, { ...defaults, detected: false })));
  assert(!catalogSucceeded(trace(down(2, "app1", "app2"))));
  assert.equal(traffic(g, 160).served, 120);
  assert.equal(traffic(preset(2), 160).served, 160);
});
test("cache hit bypasses DB, unavailable cache falls back, unavailable database fails cold reads", () => {
  assert(
    !trace(preset(5), { ...defaults, hit: true }).some((e) => e.to === "db"),
  );
  assert(catalogSucceeded(trace(down(5, "redis"), { ...defaults, hit: true })));
  assert(!catalogSucceeded(trace(down(5, "db"))));
});
test("different keys select different shards; warm connections skip resolution", () => {
  const graph = preset(7);
  const tokens = ringTokens(2);
  const owners = ["db", "shard1"];
  for (let key = 0; key < PRODUCT_COUNT; key++) {
    assert(trace(graph, { ...defaults, key }).some((e) => e.to === owners[ringOwner(tokens, key)]));
    const grown = ringOwner(ringTokens(3), key);
    assert(grown === 2 || grown === ringOwner(tokens, key));
  }
  assert(
    !trace(preset(0), { ...defaults, warm: true }).some((e) => e.to === "dns"),
  );
});
test("disconnecting the database changes the simulated result", () => {
  const g = preset(1);
  g.edges = g.edges.filter((e) => e.to !== "db");
  assert.equal(traffic(g, 50).served, 0);
});
test("shared session outage rejects the request; image hit and miss follow distinct paths", () => {
  assert(!catalogSucceeded(trace(down(4, "redis"))));
  const options = { ...defaults, asset: true };
  assert(trace(preset(9), options).some((e) => e.to === "images"));
  assert(
    !trace(preset(9), { ...options, hit: true }).some((e) => e.to === "images"),
  );
});
test("capstone feasibility includes the app and persistent storage on each read", () => {
  const g = preset(2);
  g.nodes.filter((n) => n.role === "app").forEach((n) => (n.capacity = 180));
  for (const app of g.nodes.filter((n) => n.role === "app")) {
    const altered = {
      ...g,
      nodes: g.nodes.map((n) => ({ ...n, up: n.id !== app.id })),
    };
    assert.equal(traffic(altered, 160, true).served, 160);
  }
  assert.equal(traffic(preset(0), 160, true).served, 0);
});
test("bursts fill bounded queues and shed load while steady traffic stays within budget", () => {
  const graph = preset(2);
  const steady = simulateTraffic(graph, defaultWorkload);
  const burst = simulateTraffic(graph, { ...defaultWorkload, burst: true });
  assert.equal(steady.served, steady.offered);
  assert(burst.failures.shed > 0);
  assert(burst.p95! > steady.p95!);
  assert.equal(burst.served + Object.values(burst.failures).reduce((a, b) => a + b, 0), burst.offered);
});
test("a cache flush increases storage work and a held app worker limits concurrency", () => {
  const warm = simulateTraffic(preset(5), defaultWorkload);
  const flush = simulateTraffic(preset(5), { ...defaultWorkload, flushCache: true });
  assert(flush.hits < warm.hits);
  assert(flush.lateOriginReads > warm.lateOriginReads);
  const constrained = simulateTraffic(preset(2), { ...defaultWorkload, appWorkers: 1, dbConnections: 1 });
  assert(constrained.served < constrained.offered);
  assert(constrained.pools.some((p) => p.id.startsWith("app") && p.peakWaiting > 0));
});
