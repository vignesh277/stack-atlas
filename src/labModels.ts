import { PRODUCT_COUNT, ringOwner, ringTokens } from "./sharding.ts";

// All inputs use the units shown in the lab controls.
export type Policy = "round-robin" | "weighted";
export function balance(
  servers: number,
  traffic: number,
  capacity: number,
  policy: Policy,
  slowFirst: boolean,
  firstDown = false,
) {
  const nodes = Array.from({ length: servers }, (_, i) => ({
    name: "App " + (i + 1),
    capacity:
      firstDown && i === 0
        ? 0
        : Math.max(1, Math.floor(capacity / (i === 0 && slowFirst ? 2 : 1))),
    assigned: 0,
  }));
  const healthy = nodes.filter((node) => node.capacity > 0);
  for (let i = 0; i < traffic && healthy.length; i++) {
    let next = healthy[i % healthy.length];
    if (policy === "weighted") {
      next = healthy.reduce((best, node) =>
        (node.assigned + 1) / node.capacity <
        (best.assigned + 1) / best.capacity
          ? node
          : best,
      );
    }
    next.assigned++;
  }
  const served = nodes.reduce(
    (sum, node) => sum + Math.min(node.capacity, node.assigned),
    0,
  );
  return { nodes, served, rejected: traffic - served };
}

function random(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function cacheRun(
  capacity: number,
  ttlSeconds: number,
  target: number,
  cacheMs: number,
  dbMs: number,
  available: boolean,
) {
  const entries = new Map<number, number>();
  const rng = random(73);
  let hits = 0;
  const requests = 1000;
  const history: boolean[] = [];
  for (let i = 0; i < requests; i++) {
    const repeat = rng() < target / 100;
    const hotKey = Math.floor(rng() * 8);
    const key = repeat ? hotKey : i + 8;
    const now = 10 * i;
    // Reinsert on a hit to move the key to the MRU end; preserve its expiry.
    for (const [stored, expiresAt] of entries)
      if (expiresAt <= now) entries.delete(stored);
    const expiresAt = entries.get(key);
    const hit = available && expiresAt !== undefined;
    if (hit) hits++;
    if (i >= requests - 40) history.push(hit);
    if (available && capacity && ttlSeconds) {
      entries.delete(key);
      entries.set(key, expiresAt ?? now + ttlSeconds * 1000);
      if (entries.size > capacity) entries.delete(entries.keys().next().value!);
    }
  }
  const misses = requests - hits;
  return {
    hits,
    misses,
    history,
    ratio: (100 * hits) / requests,
    average: (available ? cacheMs : 0) + (misses * dbMs) / requests,
  };
}

export type ReplicaState = {
  time: number;
  primary: number;
  replica: number;
  primaryUp: boolean;
  promoted: boolean;
  pending: { due: number; version: number }[];
};
export const freshReplica = (): ReplicaState => ({
  time: 0,
  primary: 10,
  replica: 10,
  primaryUp: true,
  promoted: false,
  pending: [],
});
type ReplicaAction =
  | { type: "write"; lag: number }
  | { type: "advance" | "fail" | "promote" };
export function replicate(
  state: ReplicaState,
  action: ReplicaAction,
): ReplicaState {
  if (action.type === "advance") {
    const time = state.time + 1;
    const received = state.pending.filter((msg) => msg.due <= time);
    return {
      ...state,
      time,
      replica: Math.max(state.replica, ...received.map((msg) => msg.version)),
      pending: state.pending.filter((msg) => msg.due > time),
    };
  }
  if (action.type === "fail") return { ...state, primaryUp: false };
  if (action.type === "promote" && !state.primaryUp && !state.promoted) {
    return { ...state, promoted: true, pending: [] };
  }
  if (action.type === "write") {
    if (state.promoted) return { ...state, replica: state.replica + 1 };
    if (!state.primaryUp) return state;
    const version = state.primary + 1;
    if (action.lag === 0 && !state.pending.length)
      return { ...state, primary: version, replica: version, pending: [] };
    // Later versions cannot overtake their predecessors in one ordered log.
    const due = Math.max(
      state.time + action.lag,
      state.pending.at(-1)?.due ?? 0,
    );
    return {
      ...state,
      primary: version,
      pending: [...state.pending, { due, version }],
    };
  }
  return state;
}

export function hashRing(count: number, virtualNodes: number) {
  const tokens = ringTokens(count, virtualNodes);
  const keys = Array.from({ length: PRODUCT_COUNT }, (_, key) => ringOwner(tokens, key));
  return { tokens, keys };
}

export function retryRead(
  outage: number,
  timeout: number,
  retryLimit: number,
  deadline: number,
) {
  const attempts: { start: number; end: number; outcome: string }[] = [];
  let start = 0;
  for (let i = 0; i <= retryLimit && start < deadline; i++) {
    const healthy = start >= outage;
    const duration = healthy ? Math.min(20, timeout) : timeout;
    const end = Math.min(start + duration, deadline);
    const success = healthy && timeout >= 20 && start + 20 <= deadline;
    attempts.push({
      start,
      end,
      outcome: success ? "200 OK" : end === deadline ? "Deadline" : "Timeout",
    });
    if (success) break;
    start = end + 25 * 2 ** i;
  }
  return attempts;
}
