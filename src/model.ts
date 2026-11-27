import { ringOwner, ringTokens } from "./sharding.ts";

export const roles = {
  client: ["Browser", "Sends catalog reads and displays the returned product."],
  dns: ["DNS resolver", "Returns the address of the public endpoint."],
  gateway: ["API gateway", "Checks and forwards inbound API requests."],
  lb: ["Load balancer", "Selects a healthy application instance."],
  app: [
    "App server",
    "Validates the request and assembles a product response.",
  ],
  host: [
    "Catalog host",
    "Runs the application and product store on one machine.",
  ],
  cache: ["Redis cache", "Stores expiring copies of frequently read products."],
  db: ["PostgreSQL", "Persists products and acknowledges writes."],
  replica: ["Read replica", "Replays the primary log and serves reads."],
  shard: ["Database shard", "Owns a subset of the catalog key space."],
  queue: ["Message queue", "Buffers work until a consumer acknowledges it."],
  worker: ["Worker", "Consumes queued work outside the request path."],
  store: ["Object storage", "Persists product images as objects."],
  cdn: ["CDN", "Serves cached images near their readers."],
} as const;
export type Role = keyof typeof roles;
export type Part = {
  id: string;
  role: Role;
  label: string;
  x: number;
  y: number;
  up: boolean;
  capacity: number;
  ms: number;
};
export type Wire = { from: string; to: string; protocol: string };
export type Graph = { nodes: Part[]; edges: Wire[] };
export type Event = {
  from: string;
  to: string;
  message: string;
  ms: number;
  failed?: boolean;
  operation?: "visit" | "cache-read" | "cache-write";
};
export function part(
  role: Role,
  id: string,
  x: number,
  y: number,
  label: string = roles[role][0],
): Part {
  return {
    id,
    role,
    label,
    x,
    y,
    up: true,
    capacity: role === "app" ? 120 : 500,
    ms: role === "db" || role === "shard" ? 12 : role === "cache" ? 1 : 3,
  };
}
export function protocol(from: Role, to: Role) {
  if (to === "dns") return "DNS";
  if (["db", "replica", "shard"].includes(to))
    return from === "db" ? "WAL" : "SQL";
  if (to === "cache") return "RESP";
  if (to === "queue" || from === "queue") return "AMQP";
  return "HTTPS";
}
export function wire(a: Part, b: Part): Wire {
  return { from: a.id, to: b.id, protocol: protocol(a.role, b.role) };
}
export function preset(i: number): Graph {
  const nodes: Part[] = [],
    edges: Wire[] = [];
  function add(r: Role, id: string, x: number, y: number, name?: string) {
    const p = part(r, id, x, y, name);
    nodes.push(p);
    return p;
  }
  function link(a: Part, b: Part) {
    edges.push(wire(a, b));
  }
  const c = add("client", "client", 80, 145);
  if (i === 0) {
    const dns = add("dns", "dns", 295, 60);
    const host = add("host", "host", 505, 145);
    link(c, dns);
    link(c, host);
    return { nodes, edges };
  }
  let entry = c;
  if (i >= 2) {
    entry = add("lb", "lb", 225, 145);
    link(c, entry);
  }
  const apps =
    i >= 2
      ? [
          add("app", "app1", 405, 70, "App server A"),
          add("app", "app2", 405, 225, "App server B"),
        ]
      : [add("app", "app1", 285, 145)];
  apps.forEach((a) => link(entry, a));
  const db = add(
    i === 7 ? "shard" : "db",
    "db",
    680,
    i >= 5 ? 185 : 145,
    i === 7 ? "Shard 1" : "PostgreSQL",
  );
  apps.forEach((a) => link(a, db));
  if (i === 4 || i === 5 || i >= 8) {
    const cache = add(
      "cache",
      "redis",
      668,
      45,
      i === 4 ? "Session store" : "Redis",
    );
    apps.forEach((a) => link(a, cache));
  }
  if (i === 6 || i === 9) {
    const r = add("replica", "replica", 685, i === 6 ? 46 : 300);
    link(db, r);
    apps.forEach((a) => link(a, r));
  }
  if (i === 7) {
    const s = add("shard", "shard1", 680, 45, "Shard 2");
    apps.forEach((a) => link(a, s));
  }
  if (i === 9) {
    const cdn = add("cdn", "cdn", 225, 335, "Image CDN"),
      storage = add("store", "images", 405, 335, "Image bucket");
    link(c, cdn);
    link(cdn, storage);
  }
  return { nodes, edges };
}
export type Settings = {
  hit: boolean;
  warm: boolean;
  detected: boolean;
  key: number;
  sequence: number;
  operation: "read" | "write";
  shared: boolean;
  asset?: boolean;
};
export const defaults: Settings = {
  hit: false,
  warm: false,
  detected: true,
  key: 42,
  sequence: 0,
  operation: "read",
  shared: true,
};
export function trace(g: Graph, opts: Settings = defaults): Event[] {
  const events: Event[] = [],
    visited = new Set<string>(),
    path: Part[] = [];
  const send = (a: Part, b: Part, message: string, ms = b.ms, failed = false, operation?: Event["operation"]) =>
    events.push({ from: a.id, to: b.id, message, ms, failed, operation });
  const client = g.nodes.find((n) => n.role === "client");
  if (!client) return [];
  let n: Part = client;
  const targets = (a: Part) =>
    g.edges
      .filter((e) => e.from === a.id)
      .flatMap((e) => g.nodes.filter((p) => p.id === e.to));
  const dns = targets(client).find((p) => p.role === "dns");
  if (dns && !opts.warm) {
    send(client, dns, "Resolve catalog.local", 2, !dns.up);
    if (!dns.up) return events;
    send(dns, client, "Endpoint address returned", 1);
  }
  if (!n.up) {
    send(n, n, "Client offline", 0, true);
    return events;
  }
  while (true) {
    if (visited.has(n.id)) {
      send(n, n, "Routing cycle detected", 0, true);
      return events;
    }
    visited.add(n.id);
    path.push(n);
    let next = targets(n).filter((p) => p.role !== "dns");
    if (
      n.role === "client" &&
      next.some((p) => p.role === "cdn") &&
      next.length > 1
    ) {
      next = next.filter((p) =>
        opts.asset ? p.role === "cdn" : p.role !== "cdn",
      );
    }
    if (n.role === "cdn" && opts.hit) {
      send(n, n, "Fresh image at the edge", 1);
      break;
    }
    if (n.role === "host") {
      send(n, n, "Read product from the local store", 5);
      break;
    }
    if (["db", "shard", "replica", "store", "worker"].includes(n.role)) {
      send(
        n,
        n,
        opts.operation === "write"
          ? "Commit product update"
          : n.role === "store"
            ? "Read image bytes"
            : "Read stored product",
        n.ms,
      );
      break;
    }
    if (n.role === "app") {
      const cache = next.find((p) => p.role === "cache");
      if (cache && opts.operation === "read") {
        const session = cache.label === "Session store";
        if (!session || opts.shared) {
          send(
            n,
            cache,
            session ? "Look up session" : "GET product:" + opts.key,
            cache.up ? cache.ms : 8,
            !cache.up,
            session ? "visit" : "cache-read",
          );
          if (session && !cache.up) {
            send(n, n, "503 · Session could not be verified", 0, true);
            return events;
          }
          if (cache.up) {
            send(
              cache,
              n,
              session
                ? "Session found"
                : opts.hit
                  ? "Cached product"
                  : "Cache miss",
              1,
            );
            if (!session && opts.hit) break;
          }
        } else if (opts.sequence % 2 === 1) {
          send(n, n, "401 · Session belongs to the other instance", 1, true);
          return events;
        }
      }
      next = next.filter((p) => p.role !== "cache");
      const shards = next.filter((p) => p.role === "shard");
      if (shards.length) next = [shards[ringOwner(ringTokens(shards.length), opts.key)]];
      else {
        const r = next.find((p) => p.role === "replica" && p.up);
        if (r && opts.operation === "read") next = [r];
        else next = next.filter((p) => p.role !== "replica");
      }
    }
    if (n.role === "lb" && opts.detected) next = next.filter((p) => p.up);
    if (!next.length) {
      send(
        n,
        n,
        n.role === "lb"
          ? "503 · No healthy upstream"
          : "No route to a catalog handler",
        0,
        true,
      );
      return events;
    }
    const b = next[n.role === "lb" ? opts.sequence % next.length : 0];
    if (n.role === "client" && !opts.warm) {
      send(n, b, "Establish TLS connection", b.up ? 4 : 20, !b.up);
      if (!b.up) return events;
    }
    send(
      n,
      b,
      b.up
        ? (opts.operation === "write" ? "PUT" : "GET") +
            (opts.asset ? " image/" : " product/") +
            opts.key
        : "Timeout waiting for " + b.label,
      b.up ? b.ms : 20,
      !b.up,
      "visit",
    );
    if (!b.up) return events;
    n = b;
  }
  for (let i = path.length - 1; i > 0; i--) {
    const a = path[i],
      b = path[i - 1];
    send(a, b, opts.asset ? "Image response" : "Product response", 1);
    if (b.role === "app" && opts.operation === "read" && !opts.hit) {
      const cache = targets(b).find(
        (p) => p.role === "cache" && p.label !== "Session store" && p.up,
      );
      if (cache) send(b, cache, "SET product with expiry", cache.ms, false, "cache-write");
    }
  }
  return events;
}
export function catalogSucceeded(events: Event[]) {
  return (
    events.length > 0 &&
    !events.at(-1)?.failed &&
    events.at(-1)?.to === events[0]?.from
  );
}
export function traffic(g: Graph, rate: number, requireCatalogPath = false) {
  const counts: Record<string, number> = {};
  let served = 0,
    total = 0;
  for (let i = 0; i < rate; i++) {
    const e = trace(g, { ...defaults, warm: true, sequence: i, key: i });
    const ids = [...new Set(e.flatMap((s) => [s.from, s.to]))];
    if (
      ids.some(
        (id) =>
          (counts[id] || 0) >=
          (g.nodes.find((n) => n.id === id)?.capacity ?? 0),
      )
    )
      continue;
    ids.forEach((id) => (counts[id] = (counts[id] || 0) + 1));
    const durableRead =
      !requireCatalogPath ||
      (ids.some((id) => g.nodes.some((n) => n.id === id && n.role === "app")) &&
        ids.some((id) =>
          g.nodes.some(
            (n) => n.id === id && ["db", "shard", "replica"].includes(n.role),
          ),
        ));
    if (catalogSucceeded(e) && durableRead) {
      served++;
      total += e.reduce((a, b) => a + b.ms, 0);
    }
  }
  return { served, counts, latency: served ? total / served : 0 };
}
