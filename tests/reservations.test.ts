import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptedCount,
  advanceSchedule,
  nextAction,
  startSchedule,
  type Schedule,
  type Shopper,
} from "../src/course/reservations.ts";
test("same interleaving exposes a lost update and a recoverable version conflict", () => {
  const order: Shopper[] = [0, 1, 0, 1];
  const blind = order.reduce(
    (s, i) => advanceSchedule(s, i, "blind"),
    startSchedule(),
  );
  assert.equal(blind.stock, 1);
  assert.equal(acceptedCount(blind), 2);
  let checked = order.reduce(
    (s, i) => advanceSchedule(s, i, "versioned"),
    startSchedule(),
  );
  assert.equal(checked.attempts[1].status, "conflict");
  assert.equal(checked.version, 1);
  checked = advanceSchedule(
    advanceSchedule(checked, 1, "versioned"),
    1,
    "versioned",
  );
  assert.equal(checked.stock, 0);
  assert.equal(acceptedCount(checked), 2);
});
test("all reachable version-checked schedules conserve stock and terminate", () => {
  function inspect(s: Schedule) {
    assert.equal(s.stock + acceptedCount(s), s.opening);
    assert(s.stock >= 0);
    assert(s.events.length <= 6);
    for (const who of [0, 1] as Shopper[]) {
      if (nextAction(s, who)) inspect(advanceSchedule(s, who, "versioned"));
      else assert.equal(advanceSchedule(s, who, "versioned"), s);
    }
  }
  inspect(startSchedule(1));
  inspect(startSchedule(2));
});
