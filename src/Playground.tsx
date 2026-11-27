import React, { useMemo, useState } from "react";
import {
  roles,
  part,
  preset,
  wire,
  trace,
  type Role,
  type Graph,
} from "./model";
import { FlowCanvas } from "virtual:atlas-canvas";
import { Icon } from "./Icons";
import { useSaved } from "./storage";
import { defaultWorkload, simulateTraffic, type Workload } from "./trafficSimulation";
const palette: Role[] = [
  "client",
  "gateway",
  "lb",
  "app",
  "cache",
  "db",
  "replica",
  "shard",
  "queue",
  "worker",
  "store",
  "cdn",
];
const workloadControls = [
  ["rate", "Offered reads/s", 1, 2000],
  ["appWorkers", "Workers per app", 1, 64],
  ["dbConnections", "Connections per storage node", 1, 64],
  ["queueLimit", "Waiting slots per component", 0, 100],
  ["deadlineMs", "Request deadline (ms)", 20, 1000],
  ["cacheTtlMs", "Cache TTL (ms)", 0, 10000],
] as const;
function download(g: Graph) {
  const safe = (s: string) =>
    s.replace(
      /[<>&"']/g,
      (c) =>
        ({
          "<": "&lt;",
          ">": "&gt;",
          "&": "&amp;",
          '"': "&quot;",
          "'": "&apos;",
        })[c]!,
    );
  const minX = Math.min(0, ...g.nodes.map((n) => n.x - 80)),
    minY = Math.min(0, ...g.nodes.map((n) => n.y - 40));
  const size = [
    minX,
    minY,
    Math.max(600, ...g.nodes.map((n) => n.x + 80)) - minX,
    Math.max(280, ...g.nodes.map((n) => n.y + 55)) - minY,
  ].join(" ");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' +
    size +
    '"><defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10z" fill="#475e52"/></marker></defs><rect x="' +
    minX +
    '" y="' +
    minY +
    '" width="100%" height="100%" fill="#faf9f5"/>' +
    g.edges
      .map((e) => {
        const a = g.nodes.find((n) => n.id === e.from)!,
          b = g.nodes.find((n) => n.id === e.to)!;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          scale = Math.min(1, 65 / Math.abs(dx), 26 / Math.abs(dy));
        return (
          '<line x1="' +
          a.x +
          '" y1="' +
          a.y +
          '" x2="' +
          (b.x - dx * scale) +
          '" y2="' +
          (b.y - dy * scale) +
          '" stroke="#475e52" marker-end="url(#a)"/><text text-anchor="middle" font-family="monospace" font-size="11" fill="#475e52" x="' +
          (a.x + b.x) / 2 +
          '" y="' +
          ((a.y + b.y) / 2 - 5) +
          '">' +
          safe(e.protocol) +
          "</text>"
        );
      })
      .join("") +
    g.nodes
      .map(
        (n) =>
          '<g transform="translate(' +
          n.x +
          " " +
          n.y +
          ')"><rect x="-62" y="-24" width="124" height="48" fill="' +
          (n.up ? "#e0eee4" : "#f6d9cf") +
          '" stroke="#678572" rx="6"/><text text-anchor="middle" y="5" font-family="sans-serif" font-size="13">' +
          safe(n.label) +
          "</text></g>",
      )
      .join("") +
    "</svg>";
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "catalog-architecture.svg";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Playground() {
  const [g, G] = useSaved<Graph>("working-graph", preset(1)),
    [saves, Save] = useSaved<Record<string, Graph>>("designs", {}),
    [notes, N] = useSaved("rationale", "");
  const [sel, S] = useState(""),
    [dest, D] = useState(""),
    [name, Name] = useState("Catalog design"),
    [workload, setWorkload] = useState(defaultWorkload),
    [msg, M] = useState(""),
    [graded, A] = useState(false);
  const [sellerRead, setSellerRead] = useSaved("capstone-seller-read", "");
  const [partitionRead, setPartitionRead] = useSaved("capstone-partition-read", "");
  const n = g.nodes.find((p) => p.id === sel),
    result = useMemo(() => simulateTraffic(g, workload), [g, workload]),
    events = trace(g);
  function changeWorkload<K extends keyof Workload>(key: K, value: Workload[K]) {
    setWorkload((previous) => ({ ...previous, [key]: value }));
    A(false);
  }
  const change = (next: Graph) => {
    G(next);
    A(false);
  };
  function add(r: Role, x?: number, y?: number) {
    let nx = x,
      ny = y;
    if (nx === undefined || ny === undefined) {
      for (let slot = 0; slot < 64; slot++) {
        const cx = 90 + (slot % 4) * 185,
          cy = 65 + Math.floor(slot / 4) * 120;
        if (
          !g.nodes.some(
            (node) => Math.abs(node.x - cx) < 160 && Math.abs(node.y - cy) < 110,
          )
        ) {
          nx = cx;
          ny = cy;
          break;
        }
      }
      if (nx === undefined || ny === undefined) {
        nx = 90 + (g.nodes.length % 4) * 185;
        ny = 65 + Math.floor(g.nodes.length / 4) * 120;
      }
    }
    const p = part(r, crypto.randomUUID?.() || "p" + Date.now(), nx, ny);
    change({ ...g, nodes: [...g.nodes, p] });
    S(p.id);
  }
  function move(id: string, x: number, y: number) {
    change({
      ...g,
      nodes: g.nodes.map((p) => (p.id === id ? { ...p, x, y } : p)),
    });
  }
  function connect(a: string, b: string) {
    const p = g.nodes.find((n) => n.id === a),
      q = g.nodes.find((n) => n.id === b);
    if (!p || !q || a === b || g.edges.some((e) => e.from === a && e.to === b))
      return;
    change({ ...g, edges: [...g.edges, wire(p, q)] });
    M("Connection added.");
  }
  const capacityCheck = useMemo(() => {
    if (!graded) return null;
    const config = { ...workload, rate: 160, burst: false, cacheTtlMs: 0, flushCache: false };
    function passes(graph: Graph) {
      const sample = simulateTraffic(graph, config, true);
      return sample.served === sample.offered;
    }
    const apps = g.nodes.filter((node) => node.role === "app");
    return {
      healthy: passes(g),
      survives: apps.length > 1 && apps.every((app) => passes({
        ...g, nodes: g.nodes.map((node) => node.id === app.id ? { ...node, up: false } : node),
      })),
    };
  }, [g, graded, workload]);
  const consistencyCorrect = sellerRead === "caught-up" && partitionRead === "unavailable";
  return (
    <article className="workshop">
      <div className="kicker">
        <Icon name="grid" size={15} /> Design workspace
      </div>
      <h1>Architecture playground</h1>
      <p className="lead">
        Build a catalog deployment, trace its requests, and test how it behaves
        when an instance goes offline.
      </p>
      <div className="panel">
        <div className="toolbar">
          <label>
            Blueprint{" "}
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value !== "") {
                  change(
                    e.target.value === "empty"
                      ? { nodes: [], edges: [] }
                      : preset(+e.target.value),
                  );
                  S("");
                  e.target.value = "";
                }
              }}
            >
              <option value="">Load a preset…</option>
              <option value="empty">Empty canvas</option>
              <option value="0">Single server</option>
              <option value="2">Balanced catalog</option>
              <option value="5">Cached catalog</option>
            </select>
          </label>
          <button onClick={() => download(g)}>Export SVG</button>
        </div>
        <div className="palette">
          {palette.map((r) => (
            <button
              draggable
              onDragStart={(e) => e.dataTransfer.setData("text/plain", r)}
              onClick={() => add(r)}
              key={r}
            >
              + {roles[r][0]}
            </button>
          ))}
        </div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const r = e.dataTransfer.getData("text/plain") as Role;
            if (palette.includes(r)) {
              const b = e.currentTarget.getBoundingClientRect();
              add(
                r,
                Math.max(65, ((e.clientX - b.left) / b.width) * 700),
                Math.max(50, ((e.clientY - b.top) / b.height) * 270),
              );
            }
          }}
        >
          <FlowCanvas
            g={g}
            id="playground"
            selected={sel}
            onSelect={S}
            onMove={move}
            onConnect={connect}
          />
        </div>
        <div className="formarea">
          <label>
            Inspect component{" "}
            <select value={sel} onChange={(e) => S(e.target.value)}>
              <option value="">Choose a component</option>
              {g.nodes.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {n && (
            <>
              <p>{roles[n.role][1]}</p>
              <div className="controls">
                {(["label", "capacity", "ms"] as const).map((k) => (
                  <label key={k}>
                    {k === "label"
                      ? "Name"
                      : k === "ms"
                        ? "Latency (ms)"
                        : "Capacity (req/s)"}{" "}
                    <input
                      type={k === "label" ? "text" : "number"}
                      min="1"
                      max={k === "ms" ? 10000 : 100000}
                      value={n[k]}
                      onChange={(e) =>
                        change({
                          ...g,
                          nodes: g.nodes.map((p) =>
                            p.id === sel
                              ? {
                                  ...p,
                                  [k]:
                                    k === "label"
                                      ? e.target.value.slice(0, 30)
                                      : Math.max(1, +e.target.value),
                                }
                              : p,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <button
                  onClick={() =>
                    change({
                      ...g,
                      nodes: g.nodes.map((p) =>
                        p.id === sel ? { ...p, up: !p.up } : p,
                      ),
                    })
                  }
                >
                  {n.up ? "Disable" : "Restore"}
                </button>
                <button
                  onClick={() => {
                    change({
                      nodes: g.nodes.filter((p) => p.id !== sel),
                      edges: g.edges.filter(
                        (e) => e.from !== sel && e.to !== sel,
                      ),
                    });
                    S("");
                  }}
                >
                  Remove node
                </button>
              </div>
              <div className="controls">
                <label>
                  Connect to{" "}
                  <select value={dest} onChange={(e) => D(e.target.value)}>
                    <option value="">Select destination</option>
                    {g.nodes
                      .filter((p) => p.id !== sel)
                      .map((p) => (
                        <option value={p.id} key={p.id}>
                          {p.label}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  disabled={!dest || sel === dest}
                  onClick={() => connect(sel, dest)}
                >
                  Add connection
                </button>
              </div>
              {g.edges
                .filter((e) => e.from === sel)
                .map((e) => (
                  <button
                    key={e.to}
                    onClick={() =>
                      change({ ...g, edges: g.edges.filter((w) => w !== e) })
                    }
                  >
                    Disconnect {g.nodes.find((p) => p.id === e.to)?.label}
                  </button>
                ))}
            </>
          )}
        </div>
      </div>
      <h2>Traffic experiment</h2>
      <div className="controls">
        {workloadControls.map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <input type="number" min={min} max={max} value={workload[key]}
              onChange={(e) => changeWorkload(key, Math.min(max, Math.max(min, Math.floor(Number(e.target.value)))))} />
          </label>
        ))}
        <label><input type="checkbox" checked={workload.burst}
          onChange={(e) => changeWorkload("burst", e.target.checked)} /> Burst in the first 250 ms of each second</label>
        <label><input type="checkbox" checked={workload.flushCache}
          onChange={(e) => changeWorkload("flushCache", e.target.checked)} /> Flush product caches at 1 s</label>
      </div>
      <div className="metrics">
        <b>{result.served} / {result.offered}<small>successful / offered</small></b>
        <b>{result.failures.shed} / {result.failures.deadline} / {result.failures.unavailable}<small>shed / timed out / unavailable</small></b>
        <b>{result.p95 === null ? "—" : result.p95 + " ms"} / {result.p99 === null ? "—" : result.p99 + " ms"}<small>successful p95 / p99</small></b>
        <b>{result.hits} / {result.hits + result.misses}<small>hits / completed cache lookups</small></b>
        <b>{result.lateOriginReads}<small>storage starts after 1 s</small></b>
      </div>
      <p>
        Two seconds of open-loop arrivals with overlapping requests, fixed service times, and FIFO queues. A component's capacity paces its starts. App workers stay occupied while downstream work runs or waits. TTL zero bypasses product caches. Repeated hot keys warm the cache after successful origin reads. Concurrent misses issue independent reads.
      </p>
      <details>
        <summary>Inspect one request and component loads</summary>
        <ol>
          {events.map((e, i) => (
            <li key={i}>
              {e.message} · {e.ms} ms
            </li>
          ))}
        </ol>
        {result.pools.map((p) => (
          <p key={p.id}>
            {p.label} · {p.started} visits · {p.peakActive}/{p.slots} peak active · {p.peakWaiting} peak waiting · {p.maxWait} ms longest wait among started visits
          </p>
        ))}
      </details>
      <div className="controls">
        <label>
          Design name{" "}
          <input value={name} onChange={(e) => Name(e.target.value)} />
        </label>
        <button
          disabled={!name.trim()}
          onClick={() => {
            Save({ ...saves, [name.trim()]: structuredClone(g) });
            M("Saved " + name.trim());
          }}
        >
          Save design
        </button>
        <select
          aria-label="Load saved design"
          value=""
          onChange={(e) => {
            if (e.target.value) {
              change(structuredClone(saves[e.target.value]));
              Name(e.target.value);
              S("");
              M("Design loaded");
            }
          }}
        >
          <option value="">Load saved design…</option>
          {Object.keys(saves).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <p role="status">{msg}</p>
      <section id="capstone">
        <span className="kicker">Module 01 / Final exercise</span>
        <h2>Design a resilient catalog</h2>
        <p>
          Serve 160 product reads per second with persistent storage. Keep
          serving all 160 when any one application instance stops. Choose a read
          consistency policy for a price update and explain its cost.
        </p>
        <p>Capacity is checked with steady traffic and product caching bypassed.</p>
        <div className="controls">
          <label>
            Seller wrote at LSN 41. Replica has applied 40. Serve the seller's next read from…
            <select value={sellerRead} onChange={(e) => setSellerRead(e.target.value)}>
              <option value="">Choose a route</option>
              <option value="any">Any healthy replica</option>
              <option value="cached">Any unexpired cached price</option>
              <option value="caught-up">Primary or a replica applied through LSN 41</option>
            </select>
          </label>
          <label>
            The primary is unreachable and the replica cannot catch up before the deadline…
            <select value={partitionRead} onChange={(e) => setPartitionRead(e.target.value)}>
              <option value="">Choose a response</option>
              <option value="stale">Return the price at LSN 40 as a successful seller read</option>
              <option value="wait">Wait indefinitely for LSN 41</option>
              <option value="unavailable">Return unavailable by the deadline</option>
            </select>
          </label>
        </div>
        <textarea
          aria-label="Consistency rationale"
          placeholder="Where should the first read after a price update go, and why?"
          value={notes}
          onChange={(e) => N(e.target.value)}
        />
        <button className="primary" onClick={() => A(true)}>
          Evaluate architecture <Icon name="arrow" />
        </button>
        {capacityCheck && (
          <div role="status">
            <p>
              {capacityCheck.healthy ? "✓" : "○"} Sustains 160
              healthy reads/s
            </p>
            <p>
              {capacityCheck.survives ? "✓" : "○"} Sustains 160 reads/s after each individual
              app failure
            </p>
            <p>
              {consistencyCorrect ? "✓ Seller read choices preserve read-your-writes and the deadline." : "○ The seller needs a copy applied through LSN 41. If none is reachable by the deadline, the read must fail explicitly."}
            </p>
            <p><strong>{capacityCheck.healthy && capacityCheck.survives && consistencyCorrect ? "Automated checks passed." : "Automated checks are incomplete."}</strong></p>
            <p>
              <b>Self-review your rationale.</b> Name the authoritative writer,
              identify a stale-read window, and explain the latency or
              availability cost of your policy.
            </p>
          </div>
        )}
      </section>
    </article>
  );
}
