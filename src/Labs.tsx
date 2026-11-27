import React, { useId, useState, type ReactNode } from "react";
import {
  balance,
  cacheRun,
  freshReplica,
  hashRing,
  replicate,
  retryRead,
  type Policy,
} from "./labModels";
import { otherOwner, PRODUCT_COUNT, productHash, VIRTUAL_NODES, type Placement } from "./sharding";
import "./labs.css";

type RangeProps = {
  label: string;
  value: number;
  change: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
};
function Range({
  label,
  value,
  change,
  min,
  max,
  step = 1,
  unit = "",
}: RangeProps) {
  const id = useId();
  return (
    <div className="lab-range">
      <div>
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>
          {value.toLocaleString("en-US")} {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => change(Number(e.target.value))}
      />
    </div>
  );
}
function Toggle({
  label,
  value,
  change,
}: {
  label: string;
  value: boolean;
  change: (v: boolean) => void;
}) {
  return (
    <label className="lab-toggle">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => change(e.target.checked)}
      />
      {label}
    </label>
  );
}
function Metrics({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="lab-metrics">
      {items.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
function Bar({
  label,
  value,
  full,
  suffix,
  danger,
}: {
  label: string;
  value: number;
  full: number;
  suffix: string;
  danger?: boolean;
}) {
  return (
    <div className="lab-bar">
      <div>
        <span>{label}</span>
        <b>{suffix}</b>
      </div>
      <span className="lab-track">
        <i
          style={{
            width: (100 * value) / (full || 1) + "%",
            backgroundColor: danger ? "var(--lab-warn)" : undefined,
          }}
        />
      </span>
    </div>
  );
}
function Frame({
  title,
  intro,
  children,
  assumption,
}: {
  title: string;
  intro: string;
  children: ReactNode;
  assumption: string;
}) {
  return (
    <div className="lab-frame">
      <header>
        <h3>{title}</h3>
        <p>{intro}</p>
      </header>
      {children}
      <details className="lab-assumptions" open>
        <summary>Model assumptions</summary>
        <p>{assumption}</p>
      </details>
    </div>
  );
}

function ConnectionLab() {
  const [reuse, setReuse] = useState(false),
    [warm, setWarm] = useState(false),
    [rtt, setRtt] = useState(30);
  const [up, setUp] = useState(true);
  const dns = reuse || warm ? 0 : 18,
    handshake = reuse ? 0 : 2 * rtt;
  const steps: [string, number][] = !up
    ? [
        ["DNS lookup", dns],
        ["Connection or read timeout", 250],
      ]
    : [
        ["DNS lookup", dns],
        ["TCP + TLS", handshake],
        ["Request and reply", rtt],
        ["Catalog lookup", 8],
      ];
  const total = steps.reduce((sum, [, ms]) => sum + ms, 0);
  return (
    <Frame
      title="Budget the first catalog read"
      intro="Try a cold visit and a repeat visit. Which stage saves the most time on a long network path?"
      assumption="Serial stages for a small response. TCP and TLS each take one round trip, the DNS lookup costs 18 ms, and a failed host consumes a fixed 250 ms timeout. A reused connection already has an address."
    >
      <div className="lab-controls">
        <Range
          label="Network round trip"
          min={5}
          max={150}
          step={5}
          value={rtt}
          change={setRtt}
          unit="ms"
        />
        <Toggle label="DNS record cached" value={warm} change={setWarm} />
        <Toggle label="Reuse open connection" value={reuse} change={setReuse} />
        <Toggle label="Host online" value={up} change={setUp} />
      </div>
      <div className="lab-chart">
        {steps.map(([label, ms]) => (
          <Bar
            key={label}
            label={label}
            value={ms}
            full={total}
            suffix={ms + " ms"}
          />
        ))}
      </div>
      <Metrics
        items={[
          ["Elapsed", total + " ms"],
          ["Result", up ? "200 OK" : "Timed out"],
        ]}
      />
    </Frame>
  );
}
function PoolLab() {
  const [connections, setConnections] = useState(4),
    [burst, setBurst] = useState(16),
    [rtt, setRtt] = useState(4);
  const slotMs = 10 + rtt,
    waves = Math.ceil(burst / connections);
  return (
    <Frame
      title="Share a connection pool"
      intro="A burst reaches the catalog API at the same instant. Increase the pool and watch when the last SQL read finishes."
      assumption="Each read holds one connection for 10 ms of database service plus one network round trip. The database serves this many concurrent connections without contention. Connection establishment and app processing are excluded."
    >
      <div className="lab-controls">
        <Range
          label="Pool size"
          min={1}
          max={12}
          value={connections}
          change={setConnections}
        />
        <Range
          label="Burst size"
          min={1}
          max={36}
          value={burst}
          change={setBurst}
          unit="reads"
        />
        <Range
          label="Database round trip"
          min={1}
          max={40}
          value={rtt}
          change={setRtt}
          unit="ms"
        />
      </div>
      <div className="lab-wave" aria-label="Query batches">
        {Array.from({ length: waves }, (_, i) => (
          <span key={i}>
            <b>{i * slotMs} ms</b>
            {Math.min(burst - i * connections, connections)} reads
          </span>
        ))}
      </div>
      <Metrics
        items={[
          ["Initially waiting", Math.max(0, burst - connections)],
          ["Batches", waves],
          ["Last completion", waves * slotMs + " ms"],
        ]}
      />
    </Frame>
  );
}
function BalanceLab({ scaling }: { scaling: boolean }) {
  const [servers, setServers] = useState(3),
    [traffic, setTraffic] = useState(210),
    [cap, setCap] = useState(80),
    [policy, setPolicy] = useState<Policy>("round-robin");
  const [slow, setSlow] = useState(true),
    [down, setDown] = useState(false),
    [db, setDb] = useState(180);
  const { nodes, served, rejected } = balance(
    servers,
    traffic,
    cap,
    policy,
    slow,
    down,
  );
  const max = Math.max(
    1,
    ...nodes.map((n) => Math.max(n.assigned, n.capacity)),
  );
  return (
    <Frame
      title={
        scaling ? "Find the next bottleneck" : "Distribute one second of reads"
      }
      intro={
        scaling
          ? "Add app instances under a fixed database budget. Identify the first change that stops increasing completed reads."
          : "Give App 1 half the normal capacity, then compare equal rotation with routing weighted by server capacity."
      }
      assumption={
        "One repeatable batch of equal-cost reads. Excess work is rejected immediately. Weighting selects the smallest next assigned-to-capacity ratio. Health changes are already visible to the balancer." +
        (scaling ? " Each accepted request needs one database read." : "")
      }
    >
      <div className="lab-controls">
        <Range
          label="App instances"
          min={1}
          max={8}
          value={servers}
          change={setServers}
        />
        <Range
          label="Incoming traffic"
          min={0}
          max={800}
          step={10}
          value={traffic}
          change={setTraffic}
          unit="req/s"
        />
        <Range
          label="Capacity per instance"
          min={20}
          max={200}
          step={10}
          value={cap}
          change={setCap}
          unit="req/s"
        />
        {scaling && (
          <Range
            label="Database capacity"
            min={40}
            max={800}
            step={20}
            value={db}
            change={setDb}
            unit="reads/s"
          />
        )}
        <label className="lab-select">
          Routing policy
          <select
            value={policy}
            onChange={(e) => setPolicy(e.target.value as Policy)}
          >
            <option value="round-robin">Round robin</option>
            <option value="weighted">Capacity weighted</option>
          </select>
        </label>
        <Toggle label="App 1 has half capacity" value={slow} change={setSlow} />
        <Toggle label="Disable App 1" value={down} change={setDown} />
      </div>
      <div className="lab-chart">
        {nodes.map((n) => (
          <Bar
            key={n.name}
            label={n.name}
            value={n.assigned}
            full={max}
            danger={n.assigned > n.capacity}
            suffix={
              n.capacity
                ? n.assigned +
                  "/" +
                  n.capacity +
                  " req/s · " +
                  Math.round(
                    (100 * Math.min(n.assigned, n.capacity)) / n.capacity,
                  ) +
                  "% busy"
                : "Offline"
            }
          />
        ))}
      </div>
      <Metrics
        items={[
          ["Completed / s", scaling ? Math.min(served, db) : served],
          ["App rejections / s", rejected],
          ...(scaling
            ? [
                ["DB rejections / s", Math.max(0, served - db)] as [
                  string,
                  number,
                ],
              ]
            : []),
        ]}
      />
    </Frame>
  );
}
function SessionLab() {
  const [shared, setShared] = useState(false),
    [store, setStore] = useState(true),
    [origin, setOrigin] = useState(true);
  const [session, setSession] = useState(false),
    [target, setTarget] = useState("B");
  const ok =
    session && (target !== "A" || origin) && (shared ? store : target === "A");
  const result =
    target === "A" && !origin
      ? "503 App offline"
      : shared && !store
        ? "503 Store offline"
        : ok
          ? "200 Signed in"
          : "401 Sign in";
  return (
    <Frame
      title="Follow a session token"
      intro="Sign in on App A, then send a request with the same cookie to either application instance."
      assumption="A sign-in stores one server-side session. Switching storage modes clears that session. Stopping App A drops local memory. A shared-store outage blocks validation until connectivity returns."
    >
      <div className="lab-controls">
        <Toggle
          label="Shared session store"
          value={shared}
          change={(v) => {
            setShared(v);
            setSession(false);
          }}
        />
        <Toggle
          label="App A online"
          value={origin}
          change={(v) => {
            setOrigin(v);
            if (!shared && !v) setSession(false);
          }}
        />
        {shared && (
          <Toggle label="Store reachable" value={store} change={setStore} />
        )}
        <label className="lab-select">
          Route next request to
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option>A</option>
            <option>B</option>
          </select>
        </label>
      </div>
      <button
        type="button"
        disabled={!origin || (shared && !store)}
        onClick={() => setSession(true)}
      >
        Sign in on App A
      </button>
      <Metrics
        items={[
          [
            "Session location",
            session ? (shared ? "Shared store" : "App A") : "No session",
          ],
          ["Read on App " + target, result],
        ]}
      />
    </Frame>
  );
}
function CacheLab() {
  const [cap, setCap] = useState(12),
    [ttl, setTtl] = useState(1),
    [target, setTarget] = useState(85),
    [db, setDb] = useState(40),
    [cache, setCache] = useState(2),
    [up, setUp] = useState(true);
  const result = cacheRun(cap, ttl, target, cache, db, up);
  return (
    <Frame
      title="Measure the effective hit rate"
      intro="Replay 1,000 catalog reads. Shrink the cache or shorten its TTL and compare the target reuse with the measured hit rate."
      assumption="100 reads/s for 10 s, starting empty. The target controls how often a key comes from a hot set of eight products. Other keys appear once. LRU eviction, fixed expiry from insertion, serial cache-aside reads and zero fill cost. An unavailable cache is bypassed immediately."
    >
      <div className="lab-controls">
        <Range
          label="Cache capacity"
          min={0}
          max={40}
          value={cap}
          change={setCap}
          unit="keys"
        />
        <Range
          label="TTL"
          min={0}
          max={5}
          step={0.1}
          value={ttl}
          change={setTtl}
          unit="s"
        />
        <Range
          label="Target hit ratio (hot-key share)"
          min={0}
          max={100}
          step={5}
          value={target}
          change={setTarget}
          unit="%"
        />
        <Range
          label="Database latency"
          min={5}
          max={100}
          value={db}
          change={setDb}
          unit="ms"
        />
        <Range
          label="Cache latency"
          min={1}
          max={10}
          value={cache}
          change={setCache}
          unit="ms"
        />
        <Toggle label="Cache available" value={up} change={setUp} />
      </div>
      <p className="lab-caption">
        Last 40 reads · filled = hit · outlined = miss
      </p>
      <div className="lab-hitstrip">
        {result.history.map((hit, i) => (
          <i
            key={i}
            className={hit ? "is-hit" : ""}
            title={"Read " + (961 + i) + (hit ? " hit" : " miss")}
          />
        ))}
      </div>
      <Metrics
        items={[
          ["Measured hit rate", result.ratio.toFixed(1) + "%"],
          ["Database reads", result.misses],
          ["Mean latency", result.average.toFixed(1) + " ms"],
        ]}
      />
    </Frame>
  );
}
function ReplicaLab() {
  const [state, update] = useState(freshReplica),
    [lag, setLag] = useState(3);
  const [lastRead, setLastRead] = useState("No read yet");
  const [promotionLoss, setLoss] = useState<number | null>(null);
  const secondaryName = state.promoted ? "New primary" : "Replica";
  return (
    <Frame
      title="Read a price before replication catches up"
      intro="Raise the price on the primary and read the replica immediately. Advance time or promote the replica after a failure."
      assumption="One asynchronous ordered log. A write acknowledges on its primary. Sent updates may arrive after that primary fails. Promotion fences the old primary and discards undelivered records. Lag applies to new writes. Prices rise by one unit per write."
    >
      <div className="lab-controls">
        <Range
          label="Propagation delay"
          min={0}
          max={8}
          value={lag}
          change={setLag}
          unit="ticks"
        />
      </div>
      <div className="lab-wave">
        <span>
          <b>Original primary</b>
          {state.primaryUp ? "$" + state.primary : "Offline"}
        </span>
        <span>
          <b>Replication log</b>
          {state.pending.length} in transit
        </span>
        <span>
          <b>{secondaryName}</b>${state.replica}
        </span>
      </div>
      <div className="lab-buttons">
        <button
          disabled={!state.primaryUp && !state.promoted}
          onClick={() =>
            update((prev) => replicate(prev, { type: "write", lag }))
          }
        >
          Write +$1
        </button>
        <button
          onClick={() =>
            setLastRead("$" + state.replica + " at t=" + state.time)
          }
        >
          Read {secondaryName.toLowerCase()}
        </button>
        <button
          onClick={() => update((prev) => replicate(prev, { type: "advance" }))}
        >
          Advance 1 tick
        </button>
        <button
          disabled={!state.primaryUp}
          onClick={() => update((prev) => replicate(prev, { type: "fail" }))}
        >
          Fail primary
        </button>
        <button
          disabled={state.primaryUp || state.promoted}
          onClick={() => {
            setLoss(state.primary - state.replica);
            update((prev) => replicate(prev, { type: "promote" }));
          }}
        >
          Promote replica
        </button>
        <button
          onClick={() => {
            update(freshReplica());
            setLoss(null);
            setLastRead("No read yet");
          }}
        >
          Reset
        </button>
      </div>
      <Metrics
        items={[
          ["Clock", "t=" + state.time],
          ["Last read", lastRead],
          [
            promotionLoss === null
              ? "Next delivery"
              : "Writes lost on promotion",
            promotionLoss === null
              ? state.pending.length
                ? "t=" + state.pending[0].due
                : "None"
              : promotionLoss,
          ],
        ]}
      />
    </Frame>
  );
}
const shardColors = [
  "#1e9b86",
  "#a16cce",
  "#db7c42",
  "#548cdb",
  "#c04d80",
  "#819f35",
];
function RingLab() {
  const [count, setCount] = useState(2),
    [vn, setVn] = useState(VIRTUAL_NODES),
    [key, setKey] = useState(42);
  const [previous, setPrevious] = useState(() => hashRing(2, VIRTUAL_NODES).keys);
  const [hot, setHot] = useState(false),
    [scheme, setScheme] = useState<Placement>("ring");
  const ring = hashRing(count, vn);
  const owners = scheme === "ring" ? ring.keys : Array.from({length: PRODUCT_COUNT}, (_, key) => otherOwner(scheme, count, key));
  const tokens =
    scheme === "ring"
      ? ring.tokens
      : Array.from({ length: count }, (_, i) => ({
          owner: i,
          token: 2 ** 32 * (i / count),
        }));
  const keyFraction =
    scheme === "ring" ? productHash(key) / 2 ** 32 : key / PRODUCT_COUNT;
  const point = (f: number, radius: number) => [
    75 + radius * Math.sin(f * 2 * Math.PI),
    75 - radius * Math.cos(f * 2 * Math.PI),
  ];
  const [x, y] = point(keyFraction, 49);
  const moved = previous.filter((owner, i) => owner !== owners[i]).length;
  const ringAfterAdd = hashRing(count + 1, vn).keys;
  const ringMoves = ring.keys.filter((owner, i) => owner !== ringAfterAdd[i]).length;
  const moduloMoves = ring.keys.filter((_, i) => otherOwner("modulo", count, i) !== otherOwner("modulo", count + 1, i)).length;
  const weight = Array.from({ length: count }, () => 0);
  owners.forEach((owner, i) => {
    weight[owner] += hot && i === key ? 201 : 1;
  });
  function changeTopology(n: number, v: number, mode: Placement) {
    setPrevious(owners);
    setCount(n);
    setVn(v);
    setScheme(mode);
  }
  return (
    <Frame
      title="Map keys to partitions"
      intro="Choose a product, then add a shard. Inspect which keys move and whether the busiest shard still owns the hot product."
      assumption="The initial ring matches the request trace. Adding a shard preserves the existing tokens and moves keys only to the new owner. Modulo hashing divides the same hash by the new shard count, which can change assignments between existing shards. Range placement divides 256 product IDs into contiguous spans. Migration time and replicas are excluded."
    >
      <div className="lab-controls">
        <label className="lab-select">
          Placement
          <select
            value={scheme}
            onChange={(e) => changeTopology(count, vn, e.target.value as Placement)}
          >
            <option value="ring">Consistent hash ring</option>
            <option value="modulo">Modulo hashing</option>
            <option value="range">Equal ID ranges</option>
          </select>
        </label>
        {scheme === "ring" && (
          <Range
            label="Virtual nodes per shard"
            value={vn}
            min={1}
            max={12}
            change={(v) => changeTopology(count, v, scheme)}
          />
        )}
        <Range
          label="Inspect product ID"
          min={0}
          max={255}
          value={key}
          change={setKey}
        />
        <Toggle
          label="Send 200 extra reads to this key"
          value={hot}
          change={setHot}
        />
      </div>
      <div className="lab-buttons">
        <button
          disabled={count >= 6}
          onClick={() => changeTopology(count + 1, vn, scheme)}
        >
          Add shard
        </button>
        <button
          disabled={count <= 1}
          onClick={() => changeTopology(count - 1, vn, scheme)}
        >
          Remove shard
        </button>
      </div>
      <div className="lab-ring">
        {scheme !== "modulo" && <svg
          role="img"
          aria-label={"Product " + key + " maps to shard " + (owners[key] + 1)}
          viewBox="0 0 150 150"
        >
          <circle
            cx="75"
            cy="75"
            r="55"
            fill="none"
            stroke="currentColor"
            opacity=".35"
            strokeWidth="2"
          />
          {tokens.map(({ token, owner }, i) => {
            const [tx, ty] = point(token / 2 ** 32, 55);
            return (
              <circle key={i} cx={tx} cy={ty} r="3" fill={shardColors[owner]}>
                <title>{"Shard " + (owner + 1)}</title>
              </circle>
            );
          })}
          <line
            x1="75"
            y1="75"
            x2={x}
            y2={y}
            stroke="currentColor"
            strokeDasharray="2 3"
          />
          <circle cx={x} cy={y} r="4" fill="currentColor" />
          <text
            x="75"
            y="88"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9"
          >
            product {key}
          </text>
        </svg>}
        <div className="lab-chart">
          {weight.map((w, i) => (
            <Bar
              key={i}
              label={"Shard " + (i + 1)}
              value={w}
              full={Math.max(...weight)}
              suffix={w + " reads"}
            />
          ))}
        </div>
      </div>
      <Metrics
        items={[
          ["Physical shards", count],
          ["Product owner", "Shard " + (owners[key] + 1)],
          ["Keys moved by last edit", moved + " / 256"],
          ["If one shard is added", `${ringMoves} ring / ${moduloMoves} modulo`],
        ]}
      />
    </Frame>
  );
}
function RetryLab() {
  const [outage, setOutage] = useState(120),
    [timeout, setTimeoutMs] = useState(50),
    [budget, setBudget] = useState(3),
    [deadline, setDeadline] = useState(300);
  const attempts = retryRead(outage, timeout, budget, deadline);
  const last = attempts[attempts.length - 1];
  return (
    <Frame
      title="Fit retries inside a deadline"
      intro="A database read begins during an outage. Give it a retry budget and see whether a new attempt starts after recovery."
      assumption="An idempotent read that starts during the outage times out. After recovery it takes 20 ms. Retry backoff starts at 25 ms and doubles, without jitter. No attempt begins at or after the caller deadline. Healthy replicas and hedged reads are excluded."
    >
      <div className="lab-controls">
        <Range
          label="Recovery after"
          value={outage}
          min={0}
          max={400}
          step={10}
          change={setOutage}
          unit="ms"
        />
        <Range
          label="Per-attempt timeout"
          min={10}
          max={150}
          step={10}
          value={timeout}
          change={setTimeoutMs}
          unit="ms"
        />
        <Range
          label="Maximum retries"
          value={budget}
          min={0}
          max={5}
          change={setBudget}
        />
        <Range
          label="Caller deadline"
          min={20}
          max={600}
          step={10}
          value={deadline}
          change={setDeadline}
          unit="ms"
        />
      </div>
      <div className="lab-wave">
        {attempts.map((a, i) => (
          <span key={i}>
            <b>
              Try {i + 1} · {a.start}–{a.end} ms
            </b>
            {a.outcome}
          </span>
        ))}
      </div>
      <Metrics
        items={[
          ["Backend attempts", attempts.length],
          [
            "Caller result",
            last.outcome === "200 OK" ? "200 OK" : "Unavailable",
          ],
        ]}
      />
    </Frame>
  );
}
function SizingLab() {
  const [dau, setDau] = useState(2),
    [visits, setVisits] = useState(12),
    [peak, setPeak] = useState(6),
    [hit, setHit] = useState(80),
    [write, setWrite] = useState(5),
    [size, setSize] = useState(16);
  const peakRps = ((dau * 1_000_000 * visits) / 86400) * peak,
    writes = (peakRps * write) / 100,
    reads = peakRps - writes;
  const dbReads = reads * (1 - hit / 100);
  return (
    <Frame
      title="Size a catalog for peak traffic"
      intro="Turn the audience into a workload. Change the read/write mix and see which costs remain when the cache is warm."
      assumption="Reads and writes share the peak multiplier. Each write reaches the database and each read miss costs one database operation. A healthy app serves 250 req/s, with one spare instance for failure. Payload bandwidth counts read responses only, in decimal megabits per second."
    >
      <div className="lab-controls">
        <Range
          label="Daily active users"
          min={1}
          max={20}
          value={dau}
          change={setDau}
          unit="million"
        />
        <Range
          label="Requests per user per day"
          min={1}
          max={50}
          value={visits}
          change={setVisits}
        />
        <Range
          label="Peak / average"
          min={1}
          max={12}
          value={peak}
          change={setPeak}
          unit="×"
        />
        <Range
          label="Writes"
          min={0}
          max={100}
          step={5}
          value={write}
          change={setWrite}
          unit="%"
        />
        <Range
          label="Read hit rate"
          min={0}
          max={100}
          step={5}
          value={hit}
          change={setHit}
          unit="%"
        />
        <Range
          label="Response payload"
          min={1}
          max={128}
          value={size}
          change={setSize}
          unit="KiB"
        />
      </div>
      <div className="lab-chart">
        <Bar
          label="Peak reads"
          value={reads}
          full={peakRps}
          suffix={Math.ceil(reads).toLocaleString("en-US") + "/s"}
        />
        <Bar
          label="Peak writes"
          value={writes}
          full={peakRps}
          suffix={Math.ceil(writes).toLocaleString("en-US") + "/s"}
        />
      </div>
      <Metrics
        items={[
          ["Peak requests/s", Math.ceil(peakRps).toLocaleString("en-US")],
          ["App instances (N+1)", Math.ceil(peakRps / 250) + 1],
          [
            "DB operations/s",
            Math.ceil(dbReads + writes).toLocaleString("en-US"),
          ],
          [
            "Payload bandwidth",
            ((reads * size * 1024 * 8) / 1e6).toFixed(1) + " Mb/s",
          ],
        ]}
      />
    </Frame>
  );
}

const experiments = [
  ConnectionLab,
  PoolLab,
  () => <BalanceLab scaling={false} />,
  () => <BalanceLab scaling />,
  SessionLab,
  CacheLab,
  ReplicaLab,
  RingLab,
  RetryLab,
  SizingLab,
];
export default function Labs({ index }: { index: number }) {
  const Experiment = experiments[index];
  return Experiment ? <Experiment /> : null;
}
