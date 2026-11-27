import { catalogSucceeded, defaults, trace, type Event, type Graph, type Part } from "./model.ts";

const OFFER_MS = 2000;
const CUTOFF_MS = OFFER_MS / 2;
const KEY_COUNT = 64;
const storageRoles = new Set(["db", "shard", "replica", "host"]);

export type Workload = {
  rate: number;
  burst: boolean;
  appWorkers: number;
  dbConnections: number;
  queueLimit: number;
  deadlineMs: number;
  cacheTtlMs: number;
  flushCache: boolean;
};

export const defaultWorkload: Workload = {
  rate: 160, burst: false, appWorkers: 8, dbConnections: 6, queueLimit: 20,
  deadlineMs: 200, cacheTtlMs: 5000, flushCache: false,
};

type Request = {
  arrival: number;
  key: number;
  complete: boolean;
  succeeds: boolean;
  steps: Event[];
  index: number;
  heldApps: Pool[];
};

type Pool = {
  node: Part;
  slots: number;
  active: number;
  nextStart: number;
  wake: number;
  waiting: { request: Request; step: Event; queuedAt: number }[];
  cache: Map<number, number>;
  started: number;
  peakWaiting: number;
  peakActive: number;
  maxWait: number;
};

function percentile(sorted: number[], fraction: number) {
  return sorted.length ? sorted[Math.ceil(sorted.length * fraction) - 1] : null;
}

export function simulateTraffic(graph: Graph, config: Workload, requirePersistentPath = false) {
  const pools = new Map(graph.nodes.map((node): [string, Pool] => [node.id, {
    node,
    slots: node.role === "app" ? config.appWorkers : storageRoles.has(node.role)
      ? config.dbConnections : Math.max(1, Math.ceil(node.capacity * Math.max(1, node.ms) / 1000)),
    active: 0, nextStart: 0, wake: -1, waiting: [], cache: new Map(),
    started: 0, peakWaiting: 0, peakActive: 0, maxWait: 0,
  }]));
  const horizon = OFFER_MS + config.deadlineMs;
  const tasks: (() => void)[][] = Array.from({ length: horizon + 1 }, () => []);
  const successes: number[] = [];
  const failures = { shed: 0, deadline: 0, unavailable: 0 };
  let now = 0, hits = 0, misses = 0, lateOriginReads = 0;
  const schedule = (at: number, action: () => void) => tasks[at]?.push(action);

  function finish(request: Request, outcome: "ok" | keyof typeof failures) {
    if (request.complete) return;
    request.complete = true;
    if (outcome === "ok") successes.push(now - request.arrival);
    else failures[outcome]++;
    for (const pool of request.heldApps) {
      pool.active--;
      pump(pool);
    }
  }

  function proceed(request: Request) {
    if (request.complete) return;
    const step = request.steps[request.index++];
    if (!step) {
      finish(request, request.succeeds ? "ok" : "unavailable");
      return;
    }
    const pool = pools.get(step.to)!;
    if (step.failed) {
      schedule(now + Math.max(1, Math.ceil(step.ms)), () => proceed(request));
      return;
    }
    // Already-expired requests may have been queued behind long-running work.
    pool.waiting = pool.waiting.filter((entry) => !entry.request.complete);
    const canStart = !pool.waiting.length && pool.active < pool.slots && Math.ceil(pool.nextStart) <= now;
    if (!canStart && pool.waiting.length >= config.queueLimit) {
      finish(request, "shed");
      return;
    }
    pool.waiting.push({ request, step, queuedAt: now });
    if (!canStart) pool.peakWaiting = Math.max(pool.peakWaiting, pool.waiting.length);
    pump(pool);
  }

  function pump(pool: Pool) {
    while (pool.waiting[0]?.request.complete) pool.waiting.shift();
    if (!pool.waiting.length || pool.active >= pool.slots) return;
    const readyAt = Math.ceil(pool.nextStart);
    if (readyAt > now) {
      if (pool.wake !== readyAt) {
        pool.wake = readyAt;
        schedule(readyAt, () => { pool.wake = -1; pump(pool); });
      }
      return;
    }
    const { request, step, queuedAt } = pool.waiting.shift()!;
    // Keep the fractional remainder across sub-ms rounding at a saturated pool.
    pool.nextStart = Math.max(pool.nextStart, now - (readyAt === now ? 1 : 0)) + 1000 / pool.node.capacity;
    pool.active++;
    pool.started++;
    pool.peakActive = Math.max(pool.peakActive, pool.active);
    pool.maxWait = Math.max(pool.maxWait, now - queuedAt);
    const held = pool.node.role === "app";
    if (held) request.heldApps.push(pool);
    if (storageRoles.has(pool.node.role) && now >= CUTOFF_MS) lateOriginReads++;
    schedule(now + Math.max(1, Math.ceil(step.ms)), () => {
      if (!held) pool.active--;
      if (!request.complete) {
        if (step.operation === "cache-read" && config.cacheTtlMs > 0 && !requirePersistentPath) {
          if ((pool.cache.get(request.key) ?? 0) > now) {
            hits++;
            finish(request, "ok");
          } else misses++;
        }
        if (step.operation === "cache-write" && config.cacheTtlMs > 0) {
          pool.cache.set(request.key, now + config.cacheTtlMs);
        }
        proceed(request);
      }
      pump(pool);
    });
    pump(pool);
  }

  if (config.flushCache) schedule(CUTOFF_MS, () => {
    for (const pool of pools.values()) pool.cache.clear();
  });

  const offered = config.rate * OFFER_MS / 1000;
  for (let sequence = 0; sequence < offered; sequence++) {
    const second = Math.floor(sequence / config.rate);
    const span = config.burst ? 250 : 1000;
    const at = second * 1000 + Math.floor((sequence % config.rate) * span / config.rate);
    schedule(at, () => {
      // Four of every five requests address eight hot keys. The rest use 56 colder keys.
      const index = Math.floor(sequence / 5);
      const key = sequence % 5 === 4 ? 8 + index % (KEY_COUNT - 8) : sequence % 8;
      const events = trace(graph, { ...defaults, warm: true, key, sequence });
      const steps = events.filter((event) => event.operation === "visit" || (config.cacheTtlMs > 0 && event.operation));
      const persistent = !requirePersistentPath || (
        steps.some((event) => pools.get(event.to)?.node.role === "app") &&
        steps.some((event) => storageRoles.has(pools.get(event.to)!.node.role))
      );
      const request: Request = { arrival: now, key, complete: false, steps, index: 0,
        succeeds: catalogSucceeded(events) && persistent, heldApps: [] };
      schedule(now + config.deadlineMs, () => finish(request, "deadline"));
      proceed(request);
    });
  }
  for (now = 0; now <= horizon; now++) for (const action of tasks[now]) action();

  const sorted = successes.sort((a, b) => a - b);
  return {
    offered, served: successes.length, failures, hits, misses, lateOriginReads,
    p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99),
    pools: [...pools.values()].filter(({ started }) => started > 0).map((p) => ({
      label: p.node.label, id: p.node.id, slots: p.slots, started: p.started,
      peakWaiting: p.peakWaiting, peakActive: p.peakActive, maxWait: p.maxWait,
    })),
  };
}
