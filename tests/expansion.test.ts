import assert from "node:assert/strict";
import test from "node:test";
import { advanced, lessons, modules } from "../src/course/catalog.ts";
import { advance, fresh } from "../src/course/raft.ts";
import {
  emptyQueue,
  emptyGPU,
  queueTick,
  gpuTick,
  submit,
} from "../src/course/pipelines.ts";
import { foundationAssessments } from "../src/course/foundation-assessments.ts";
test("module registry, traces and quantitative problems have distinct routes and attainable targets", () => {
  assert.equal(modules.length, 14);
  assert.equal(lessons.length, 112);
  assert.equal(new Set(lessons.map((l) => l.slug)).size, lessons.length);
  for (const u of advanced) {
    const m = u.mechanism;
    for (const hops of [m.normal, m.changed]) {
      assert(hops.length >= 3);
      for (const [a, b, protocol, msg] of hops)
        assert(m.actors[a] && m.actors[b] && protocol && msg);
    }
  }
  for (const e of [
    ...foundationAssessments,
    ...advanced.map((u) => u.experiment),
  ]) {
    const outputs = Array.from({ length: e.max - e.min + 1 }, (_, i) =>
      e.model(e.min + i),
    );
    assert(outputs.every(Number.isFinite));
    assert(
      outputs.some((n) =>
        e.condition === "at most" ? n <= e.target : n >= e.target,
      ),
    );
  }
});
test("Raft isolates a minority, replaces its divergent suffix and preserves the committed prefix", () => {
  let c = fresh();
  function act(kind: Parameters<typeof advance>[1]["kind"], id: number) {
    c = advance(c, { kind, id });
  }
  act("elect", 0);
  assert.equal(c.nodes[0].role, "leader");
  act("append", 0);
  act("sync", 0);
  act("sync", 0);
  assert.deepEqual(
    c.nodes.map((n) => n.commit),
    [1, 1, 1],
  );
  const prefix = c.nodes[0].log[0].value;
  act("partition", 0);
  act("append", 0);
  act("sync", 0);
  assert.equal(c.nodes[0].commit, 1);
  act("elect", 1);
  act("append", 1);
  act("sync", 1);
  assert.equal(c.nodes[1].commit, 2);
  assert.equal(c.nodes[1].log[0].value, prefix);
  act("partition", 0);
  act("sync", 1);
  assert.equal(c.nodes[0].role, "follower");
  assert.deepEqual(c.nodes[0].log, c.nodes[1].log);
  assert.equal(c.nodes[0].commit, 2);
});
test("outdated candidate cannot win and restarting preserves durable votes", () => {
  let c = fresh();
  const act = (kind: Parameters<typeof advance>[1]["kind"], id: number) => {
    c = advance(c, { kind, id });
  };
  act("elect", 0);
  act("partition", 2);
  act("append", 0);
  act("sync", 0);
  act("partition", 2);
  act("elect", 2);
  assert.equal(c.nodes[2].role, "candidate");
  const t = c.nodes[2].term;
  act("power", 2);
  act("power", 2);
  assert.equal(c.nodes[2].term, t);
  assert.equal(c.nodes[2].vote, 2);
});
test("queue retries terminate in the DLQ and bounded admission accounts for every arrival", () => {
  let q = emptyQueue();
  q = queueTick(q, 5, 3, true);
  assert.equal(q.done, 4);
  assert.equal(q.retries, 1);
  q = queueTick(q, 0, 1, true);
  q = queueTick(q, 0, 1, true);
  assert.equal(q.dead, 1);
  assert.equal(q.pending.length, 0);
  q = queueTick(q, 30, 0, false);
  q = queueTick(q, 2, 0, false);
  assert.equal(q.throttled, 2);
  assert.equal(q.pending.length, 30);
});
test("GPU batch admission respects reservation, releases completed jobs, and charges TTFT for waiting", () => {
  let g = emptyGPU();
  for (let i = 0; i < 5; i++) g = submit(g);
  g = gpuTick(g, 4);
  assert.equal(g.active.length, 4);
  assert.equal(g.queue.length, 1);
  assert.equal(g.active[0].first, 20);
  for (let i = 0; i < 3; i++) g = gpuTick(g, 4);
  assert.equal(g.done.length, 4);
  assert.equal(g.done[0].finish, 35);
  g = gpuTick(g, 4);
  assert.equal(g.active[0].first, 55);
  assert.equal(g.active[0].id, 5);
});
