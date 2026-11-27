import assert from "node:assert/strict";
import test from "node:test";
import {
  balance,
  cacheRun,
  freshReplica,
  hashRing,
  replicate,
  retryRead,
} from "./labModels.ts";

test("routing weights respect heterogeneous capacity; offline nodes receive zero", () => {
  assert.equal(balance(2, 150, 100, "round-robin", true).rejected, 25);
  assert.equal(balance(2, 150, 100, "weighted", true).rejected, 0);
  assert.equal(balance(1, 200, 100, "weighted", false, true).rejected, 200);
  assert.equal(
    balance(3, 123, 60, "round-robin", false, true).nodes[0].assigned,
    0,
  );
});
test("cache accounts for every read; capacity, expiry and bypass affect results", () => {
  const hot = cacheRun(8, 20, 100, 2, 30, true);
  assert.equal(hot.hits + hot.misses, 1000);
  assert.equal(hot.misses, 8);
  assert.equal(cacheRun(8, 0, 100, 2, 30, true).misses, 1000);
  assert.equal(cacheRun(1, 20, 100, 2, 30, true).hits < hot.hits, true);
  assert.equal(cacheRun(8, 20, 100, 2, 30, false).average, 30);
});
test("replica catches up after lag; early promotion can lose an acknowledged write", () => {
  const written = replicate(freshReplica(), { type: "write", lag: 2 });
  assert.equal(written.primary, 11);
  assert.equal(written.replica, 10);
  assert.equal(
    replicate(replicate(written, { type: "advance" }), { type: "advance" })
      .replica,
    11,
  );
  const promoted = replicate(replicate(written, { type: "fail" }), {
    type: "promote",
  });
  assert.equal(promoted.replica, 10);
  assert.equal(promoted.pending.length, 0);
  assert.equal(replicate(promoted, { type: "write", lag: 2 }).replica, 11);
});
test("inserted ring tokens take keys only for the new owner", () => {
  const before = hashRing(3, 4).keys,
    after = hashRing(4, 4).keys;
  const moved = after.filter((owner, i) => owner !== before[i]);
  assert.ok(moved.length && moved.length < before.length);
  assert.ok(moved.every((n) => n === 3));
});
test("retry backoff and deadline limit attempts", () => {
  assert.deepEqual(
    retryRead(70, 50, 2, 200).map((a) => [a.start, a.end, a.outcome]),
    [
      [0, 50, "Timeout"],
      [75, 95, "200 OK"],
    ],
  );
  assert.equal(retryRead(500, 100, 5, 20)[0].outcome, "Deadline");
  assert.equal(retryRead(0, 10, 0, 200)[0].outcome, "Timeout");
});
