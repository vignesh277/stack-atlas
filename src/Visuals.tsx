import React, { useEffect, useId, useRef, useState } from "react";
import {
  defaults,
  preset,
  trace,
  type Settings,
  type Event,
  type Graph,
} from "./model";
import { Picture, Inspector } from "./GraphView";
import { Icon } from "./Icons";
import { PRODUCT_COUNT } from "./sharding";
import { useThemeMode } from "./storage";
const loaders = new Map<string, Promise<void>>();
function loadScript(name: string) {
  if (!loaders.has(name))
    loaders.set(
      name,
      new Promise((resolve, reject) => {
        const s = document.createElement("script");
        const embedded = document.getElementById("vendor-" + name);
        if (embedded) {
          s.textContent = embedded.textContent;
          document.head.appendChild(s);
          resolve();
          return;
        }
        s.src = "./vendor/" + name + ".min.js";
        s.onload = () => resolve();
        s.onerror = () => {
          loaders.delete(name);
          reject(Error(name + " could not load"));
        };
        document.head.appendChild(s);
      }),
    );
  return loaders.get(name)!;
}
declare global {
  interface Window {
    mermaid: {
      initialize: (o: object) => void;
      render: (id: string, src: string) => Promise<{ svg: string }>;
    };
    katex: { render: (s: string, e: HTMLElement, o: object) => void };
  }
}
export function Mermaid({ source }: { source: string }) {
  const el = useRef<HTMLDivElement>(null),
    id = useId().replace(/[^a-z0-9]/gi, ""),
    mode = useThemeMode();
  const [error, E] = useState("");
  useEffect(() => {
    let active = true;
    loadScript("mermaid")
      .then(async () => {
        if (!active) return;
        window.mermaid.initialize({
          startOnLoad: false,
          theme: mode === "dark" ? "dark" : "neutral",
          securityLevel: "strict",
          sequence: { wrap: true },
        });
        const { svg } = await window.mermaid.render(
          "mer" + id + Math.random().toString(36).slice(2),
          source,
        );
        if (active && el.current) {
          el.current.innerHTML = svg;
          const diagram = el.current.querySelector("svg");
          const naturalWidth = diagram?.viewBox.baseVal.width;
          if (naturalWidth) {
            diagram.style.minWidth = Math.ceil(naturalWidth * 0.8) + "px";
          }
        }
      })
      .catch((e) => active && E(String(e)));
    return () => {
      active = false;
    };
  }, [source, id, mode]);
  return (
    <div className="mermaid diagramScroll" ref={el} tabIndex={0} role="region" aria-label="Architecture diagram">
      {error}
    </div>
  );
}
export function Formula({ tex }: { tex: string }) {
  const r = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    loadScript("katex")
      .then(() => {
        if (r.current)
          window.katex.render(tex, r.current, { throwOnError: false });
      })
      .catch(() => {});
  }, [tex]);
  return <span ref={r}>{tex}</span>;
}
export function Disclosure({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  const [open, O] = useState(false);
  return (
    <details onToggle={(e) => O(e.currentTarget.open)}>
      <summary>{label}</summary>
      {open && children}
    </details>
  );
}
function sequence(g: Graph, events: Event[]) {
  return [
    "sequenceDiagram",
    ...g.nodes.map((n) => "participant " + n.id + " as " + n.label),
    ...events.map(
      (e) =>
        e.from +
        (e.failed
          ? "--x"
          : e.message.toLowerCase().includes("response")
            ? "-->>"
            : "->>") +
        e.to +
        ": " +
        e.message.replace(/[:;]/g, " ") +
        " (" +
        e.ms +
        " ms)",
    ),
  ].join("\n");
}
const decisions = [
  ["Host reachable?", "Read local product", "Connection timeout"],
  ["Pool has a free connection?", "Run SQL query", "Wait until pool deadline"],
  ["Probe passed?", "Forward to app", "Remove from rotation"],
  ["App has capacity?", "Handle product read", "Reject excess load"],
  [
    "Session in shared store?",
    "Authorize on either instance",
    "Require login again",
  ],
  [
    "Unexpired cached price?",
    "Return cached value",
    "Read database and refill",
  ],
  ["Replica caught up?", "Read updated price", "Return earlier version"],
  ["First clockwise token belongs to shard 1?", "Query shard 1", "Query shard 2"],
  ["Budget left after timeout?", "Retry a safe read", "Return bounded error"],
  [
    "Edge holds fresh image?",
    "Serve cached bytes",
    "Fetch from object storage",
  ],
];
export function Studio({ index }: { index: number }) {
  const [g, G] = useState(() => preset(index)),
    [opts, O] = useState<Settings>(defaults),
    [pos, Q] = useState(0),
    [playing, Play] = useState(false),
    [selected, S] = useState(""),
    [full, F] = useState(false);
  const events = trace(g, opts),
    step = events[Math.min(pos, events.length - 1)],
    p = g.nodes.find((n) => n.id === selected),
    d = decisions[index];
  function reset() {
    Play(false);
    Q(0);
  }
  function option<K extends keyof Settings>(key: K, value: Settings[K]) {
    O({ ...opts, [key]: value });
    reset();
  }
  function toggle(id: string) {
    G({
      ...g,
      nodes: g.nodes.map((n) => (n.id === id ? { ...n, up: !n.up } : n)),
    });
    reset();
  }
  useEffect(() => {
    if (!playing) return;
    if (pos >= events.length - 1) {
      Play(false);
      return;
    }
    const t = setTimeout(() => Q(pos + 1), 950);
    return () => clearTimeout(t);
  }, [playing, pos, events.length]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === "Escape") F(false);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
  const switchPlay = () => {
    if (pos >= events.length - 1) Q(0);
    Play(!playing);
  };
  return (
    <>
      <section id="architecture">
        <div className="sectionTitle">
          <span className="kicker">Visual architecture</span>
        </div>
        <div className={"studio " + (full ? "full" : "")}>
          <header className="studiohead">
            <span className="fig">
              FIG. {String(index + 1).padStart(2, "0")}
            </span>
            <b>Architecture explorer</b>
            <button
              className="icon"
              title={full ? "Close fullscreen" : "Fullscreen diagram"}
              aria-label={full ? "Close fullscreen" : "Fullscreen diagram"}
              onClick={() => F(!full)}
            >
              <Icon name="expand" />
            </button>
          </header>
          <Picture g={g} step={step} selected={selected} onSelect={S} />
          <div className="diagramLegend">
            <span>
              <i /> Online
            </span>
            <span>
              <i /> Active hop
            </span>
            <small>Select a component to inspect</small>
          </div>
          {p && <Inspector n={p} toggle={() => toggle(p.id)} />}
          <div className="transport">
            <button className="primary" onClick={switchPlay}>
              <Icon name={playing ? "pause" : "play"} size={15} />
              {playing ? "Pause" : "Play trace"}
            </button>
            <button
              className="icon"
              aria-label="Previous step"
              disabled={pos === 0}
              onClick={() => {
                Play(false);
                Q(pos - 1);
              }}
            >
              <Icon name="back" />
            </button>
            <button
              className="icon"
              aria-label="Next step"
              disabled={pos >= events.length - 1}
              onClick={() => {
                Play(false);
                Q(pos + 1);
              }}
            >
              <Icon name="chev" />
            </button>
            <button className="icon" aria-label="Restart trace" onClick={reset}>
              <Icon name="reset" />
            </button>
            <span className="counter">
              STEP {pos + 1} / {events.length}
            </span>
          </div>
          <div className="event" aria-live={playing ? "off" : "polite"}>
            <span className={step?.failed ? "errorDot" : "liveDot"} />
            <div>
              <strong>{step?.message}</strong>
              <small>
                {g.nodes.find((n) => n.id === step?.from)?.label} →{" "}
                {g.nodes.find((n) => n.id === step?.to)?.label}
              </small>
            </div>
            <b>+{step?.ms} ms</b>
          </div>
        </div>
      </section>
      <section id="execution">
        <h2>Step-by-step execution</h2>
        <p>
          Change the request conditions, then replay the trace. Times are
          illustrative and accumulate in execution order.
        </p>
        <div className="controls">
          <label>
            <input
              type="checkbox"
              checked={opts.warm}
              onChange={(e) => option("warm", e.target.checked)}
            />{" "}
            Reuse connection
          </label>
          {index >= 2 && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={opts.detected}
                  onChange={(e) => option("detected", e.target.checked)}
                />{" "}
                Health checks updated
              </label>
              <button onClick={() => option("sequence", opts.sequence + 1)}>
                Next request · {opts.sequence + 1}
              </button>
            </>
          )}
          {(index === 5 || index >= 8) && (
            <label>
              <input
                type="checkbox"
                checked={opts.hit}
                onChange={(e) => option("hit", e.target.checked)}
              />{" "}
              Warm cache
            </label>
          )}
          {index === 4 && (
            <label>
              <input
                type="checkbox"
                checked={opts.shared}
                onChange={(e) => option("shared", e.target.checked)}
              />{" "}
              Shared sessions
            </label>
          )}
          {index === 7 && (
            <label>
              Product key{" "}
              <input
                type="number"
                min="0"
                max={PRODUCT_COUNT - 1}
                value={opts.key}
                onChange={(e) =>
                  option("key", Math.min(PRODUCT_COUNT - 1, Math.max(0, Math.floor(Number(e.target.value)))))
                }
              />
            </label>
          )}
          {index === 9 && (
            <label>
              <input
                type="checkbox"
                checked={!!opts.asset}
                onChange={(e) => {
                  O({ ...opts, asset: e.target.checked, operation: "read" });
                  reset();
                }}
              />{" "}
              Request product image
            </label>
          )}
          {(index === 6 || (index === 9 && !opts.asset)) && (
            <label>
              Operation{" "}
              <select
                value={opts.operation}
                onChange={(e) =>
                  option("operation", e.target.value as Settings["operation"])
                }
              >
                <option value="read">Read product</option>
                <option value="write">Update price</option>
              </select>
            </label>
          )}
        </div>
        <ol className="timeline">
          {events.map((e, i) => (
            <li key={i}>
              <button
                aria-current={i === pos ? "step" : undefined}
                onClick={() => {
                  Play(false);
                  Q(i);
                }}
              >
                <span>{String(i + 1).padStart(2, "0")}</span>
                {e.message}
                <small>
                  {events.slice(0, i + 1).reduce((a, b) => a + b.ms, 0)} ms
                </small>
              </button>
            </li>
          ))}
        </ol>
        <Disclosure label="Architecture schematic">
          <Mermaid
            source={[
              "flowchart LR",
              ...g.nodes.map((n) => n.id + '["' + n.label + '"]'),
              ...g.edges.map(
                (e) => e.from + " -->|" + e.protocol + "| " + e.to,
              ),
            ].join("\n")}
          />
        </Disclosure>
        <Disclosure label="Sequence diagram">
          <Mermaid source={sequence(g, events)} />
        </Disclosure>
        <Disclosure label="Decision flowchart">
          <Mermaid
            source={
              "flowchart LR\n A[Catalog request] --> B{" +
              d[0] +
              "}\n B -->|Yes| C[" +
              d[1] +
              "]\n B -->|No| D[" +
              d[2] +
              "]"
            }
          />
        </Disclosure>
        {index === 9 && (
          <Disclosure label="Deployment across two availability zones">
            <p>
              Supplementary AWS example. A public application load balancer
              reaches Docker containers in private subnets. An autoscaling group
              replaces unhealthy compute instances. The database standby
              replicates writes across zones.
            </p>
            <Mermaid
              source={`flowchart TB
Browser -->|HTTPS| CDN[CloudFront]
CDN -->|HTTPS| Bucket[S3 image bucket]
Browser -->|HTTPS| ALB
subgraph VPC[Catalog VPC]
subgraph Public[Public subnets across zones A and B]
ALB[Application Load Balancer]
end
subgraph AZ1[Zone A · private subnets]
AppA[EC2 · Docker catalog A]
Primary[RDS PostgreSQL primary]
end
subgraph AZ2[Zone B · private subnets]
AppB[EC2 · Docker catalog B]
Standby[RDS standby]
end
ALB -->|HTTPS| AppA
ALB -->|HTTPS| AppB
AppA -->|SQL over TLS| Primary
AppB -->|SQL over TLS| Primary
Primary -->|Synchronous replication| Standby
end`}
            />
          </Disclosure>
        )}
      </section>
    </>
  );
}
