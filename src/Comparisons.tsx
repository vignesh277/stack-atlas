import { useId, useState } from "react";
import type { Unit } from "./course/unit";

type Place =
  | "left"
  | "middle"
  | "right"
  | "upper"
  | "lower"
  | "upperRight"
  | "lowerRight";
type Hop = [Place, Place, string];
interface Design {
  name: string;
  nodes: Partial<Record<Place, string>>;
  hops: Hop[];
  advantage: string;
  limitation: string;
  failure: string;
  performance: string;
  use: string;
  tradeoff: string;
}
interface Comparison {
  topic: string;
  workload: string;
  outcome: string;
  designs: [Design, Design];
}

const comparisons: Comparison[] = [
  {
    topic: "Monolith vs microservices",
    workload:
      "A shopper opens one item. The page needs its catalog description and current inventory.",
    outcome:
      "If inventory is slow, independently deployed services can isolate its resource use. A useful partial response still requires an explicit policy for missing inventory.",
    designs: [
      {
        name: "Monolith",
        nodes: { left: "Browser", middle: "Shop app", right: "Shop DB" },
        hops: [
          ["left", "middle", "HTTPS · open the item page"],
          ["middle", "right", "SQL · join product and stock"],
          ["middle", "left", "HTTPS · return the assembled page"],
        ],
        advantage: "One deployment can change both modules together.",
        limitation: "The whole application rolls forward as one unit.",
        failure: "A process crash removes both modules on that instance.",
        performance: "An in-process module call adds little overhead.",
        use: "A small team refining one catalog domain.",
        tradeoff:
          "Keep module boundaries clear while sharing a release and runtime.",
      },
      {
        name: "Microservices",
        nodes: {
          left: "Page API",
          upper: "Catalog",
          lower: "Inventory",
          upperRight: "Product DB",
          lowerRight: "Stock DB",
        },
        hops: [
          ["left", "upper", "RPC · fetch description"],
          ["upper", "upperRight", "SQL · read product"],
          ["left", "lower", "RPC · fetch availability"],
          ["lower", "lowerRight", "SQL · read stock"],
        ],
        advantage: "Each domain can deploy and scale independently.",
        limitation: "Cross-service data changes need coordination.",
        failure: "A stock-service timeout can leave description available.",
        performance:
          "Parallel calls still wait for the slowest required result.",
        use: "Teams with separate ownership and different scaling needs.",
        tradeoff:
          "Pay for service operation and network calls to gain release independence.",
      },
    ],
  },
  {
    topic: "Vertical vs horizontal scaling",
    workload:
      "The catalog receives 180 reads/s. Compare a 240 reads/s instance with three 80 reads/s instances, assuming independent requests and ample database capacity.",
    outcome:
      "Both can meet the steady workload. Losing the large host removes all capacity. Losing one small host leaves 160 reads/s, a shortfall of 20 reads/s.",
    designs: [
      {
        name: "Vertical scaling",
        nodes: { left: "Browser", middle: "Large app", right: "Database" },
        hops: [
          ["left", "middle", "HTTPS · send read to one larger app"],
          ["middle", "right", "SQL · fetch product"],
        ],
        advantage: "Simple routing and one process to observe.",
        limitation: "Growth stops at the largest usable machine.",
        failure: "Losing this host removes this entire app tier.",
        performance: "180 ÷ 240 gives 75% of modeled capacity.",
        use: "A working set that needs more memory in one process.",
        tradeoff:
          "A larger instance avoids fleet coordination but concentrates risk.",
      },
      {
        name: "Horizontal scaling",
        nodes: {
          left: "Balancer",
          upper: "App A",
          middle: "App B",
          lower: "App C",
          right: "Database",
        },
        hops: [
          ["left", "upper", "HTTP · request 1 goes to A"],
          ["upper", "right", "SQL · A reads product"],
          ["left", "middle", "HTTP · request 2 goes to B"],
          ["middle", "right", "SQL · B reads product"],
          ["left", "lower", "HTTP · request 3 goes to C"],
          ["lower", "right", "SQL · C reads product"],
        ],
        advantage: "Add small increments and drain nodes for maintenance.",
        limitation: "Sessions and shared writes need coordination.",
        failure: "Healthy survivors receive the failed target’s load.",
        performance: "An even split gives 60 reads/s per healthy app.",
        use: "Independent requests with replaceable app processes.",
        tradeoff:
          "Spare capacity and load balancing cost money but improve recovery.",
      },
    ],
  },
  {
    topic: "SQL vs NoSQL",
    workload:
      "Look up a product by ID, then change a category name displayed on 500 products. Compare PostgreSQL with a document store using embedded category names.",
    outcome:
      "The normalized design updates one category row. The embedded design may touch 500 documents. Other data models in either database can change this result.",
    designs: [
      {
        name: "Relational tables",
        nodes: {
          left: "Catalog API",
          middle: "PostgreSQL",
          upperRight: "Products",
          lowerRight: "Categories",
        },
        hops: [
          ["left", "middle", "SQL · request product and category"],
          ["middle", "upperRight", "Index lookup · product ID"],
          ["middle", "lowerRight", "Join · category ID"],
        ],
        advantage: "Foreign keys and transactions express cross-row rules.",
        limitation: "Relationships need query and index design.",
        failure: "A committed category rename is atomic within this database.",
        performance: "An indexed join adds work to each applicable read.",
        use: "Related records with shared mutable attributes.",
        tradeoff: "Pay join cost to update shared facts in one place.",
      },
      {
        name: "Document collection",
        nodes: {
          left: "Catalog API",
          middle: "Document DB",
          right: "Product doc",
        },
        hops: [
          ["left", "middle", "Database protocol · get product by key"],
          ["middle", "right", "Key lookup · load embedded category"],
        ],
        advantage: "One document contains the display-ready product.",
        limitation: "Embedded category data can drift across documents.",
        failure:
          "A stopped bulk rename can leave mixed labels until reconciled.",
        performance: "One key lookup serves this read pattern.",
        use: "Self-contained aggregates predominantly read together.",
        tradeoff:
          "Denormalization shifts work from reads to shared-field updates.",
      },
    ],
  },
  {
    topic: "Synchronous vs asynchronous processing",
    workload:
      "A seller uploads one image. Generating a thumbnail takes two seconds after the upload has been stored.",
    outcome:
      "An accepted asynchronous job lets the seller leave early, but the thumbnail still needs two seconds of processing plus any queue delay.",
    designs: [
      {
        name: "Synchronous",
        nodes: { left: "Seller", middle: "Upload API", right: "Resizer" },
        hops: [
          ["left", "middle", "HTTPS · submit image"],
          ["middle", "right", "RPC · generate thumbnail"],
          ["right", "middle", "RPC reply · thumbnail ready"],
          ["middle", "left", "HTTPS · send thumbnail URL"],
        ],
        advantage: "A successful response immediately includes the result.",
        limitation: "The client waits throughout processing.",
        failure: "A lost response may conceal a completed resize.",
        performance: "Worker time is on the response path.",
        use: "Cheap work whose result is immediately required.",
        tradeoff: "A simpler result contract requires long-lived requests.",
      },
      {
        name: "Asynchronous",
        nodes: {
          left: "Seller",
          middle: "Upload API",
          upperRight: "Job queue",
          lowerRight: "Worker",
        },
        hops: [
          ["left", "middle", "HTTPS · submit image"],
          ["middle", "upperRight", "Enqueue · persist resize job"],
          ["middle", "left", "HTTP 202 · return job ID"],
          ["upperRight", "lowerRight", "Delivery · execute queued job"],
        ],
        advantage: "Absorb bursts and scale workers independently.",
        limitation: "Clients must check completion or accept notification.",
        failure: "A redelivered job needs an idempotent worker.",
        performance: "Fast acknowledgement may coexist with a long backlog.",
        use: "Media generation and other deferred tasks.",
        tradeoff:
          "A shorter foreground request adds job-state and retry management.",
      },
    ],
  },
  {
    topic: "REST vs gRPC",
    workload:
      "A pricing client reads one product price. Compare HTTP/JSON resource access with unary gRPC using Protocol Buffers.",
    outcome:
      "Both can return the same price. An ordinary browser can fetch the JSON endpoint directly. The gRPC browser path needs a compatible client and transport such as gRPC-Web.",
    designs: [
      {
        name: "REST with JSON",
        nodes: { left: "Client", middle: "Price API", right: "Product DB" },
        hops: [
          ["left", "middle", "HTTPS GET · /products/42/price"],
          ["middle", "right", "SQL · read price"],
          ["middle", "left", "HTTP 200 · JSON representation"],
        ],
        advantage: "Readable payloads and widely available HTTP tools.",
        limitation: "Clients need a contract for fields and evolution.",
        failure: "Use HTTP status plus a stable error body.",
        performance: "Freshness-aware HTTP caching can avoid a server call.",
        use: "Public browser-facing resource APIs.",
        tradeoff:
          "Choose broad interoperability and design caching explicitly.",
      },
      {
        name: "gRPC with Protobuf",
        nodes: {
          left: "Client stub",
          middle: "Price RPC",
          right: "Product DB",
        },
        hops: [
          ["left", "middle", "HTTP/2 · GetPrice request"],
          ["middle", "right", "SQL · read price"],
          ["middle", "left", "gRPC reply · price message and status"],
        ],
        advantage: "Generated clients share typed message contracts.",
        limitation: "Client tooling and schema evolution require coordination.",
        failure: "Set deadlines and handle typed status codes.",
        performance: "Compact binary messages can reduce bytes on the wire.",
        use: "Internal service calls with controlled clients.",
        tradeoff:
          "Generated contracts and streaming support add tooling requirements.",
      },
    ],
  },
  {
    topic: "Strong vs eventual consistency",
    workload:
      "A seller changes a price from 20 to 25, receives an acknowledgement, and another shopper immediately reads the same key.",
    outcome:
      "For a linearizable register, a read starting after the acknowledged write must observe 25 or a later value. An eventually consistent replica may still return 20.",
    designs: [
      {
        name: "Linearizable reads",
        nodes: { left: "Seller", middle: "Leader", right: "Shopper" },
        hops: [
          ["left", "middle", "Write · commit price 25"],
          ["middle", "left", "Ack · write completed"],
          ["right", "middle", "Read · authoritative path"],
          ["middle", "right", "Response · 25"],
        ],
        advantage: "Completed updates have a clear real-time ordering.",
        limitation: "A correct failover must preserve that ordering.",
        failure: "A partitioned client may be unable to complete a read.",
        performance: "A distant client may pay a round trip to an authority.",
        use: "Operations requiring a single up-to-date decision.",
        tradeoff:
          "Enforcing ordering can sacrifice availability during partitions.",
      },
      {
        name: "Eventual reads",
        nodes: {
          left: "Seller",
          upper: "Primary",
          lower: "Replica",
          right: "Shopper",
        },
        hops: [
          ["left", "upper", "Write · commit price 25"],
          ["upper", "left", "Ack · local commit"],
          ["right", "lower", "Read before replay · returns 20"],
          ["upper", "lower", "Replication · later apply 25"],
        ],
        advantage: "A nearby replica can serve traffic independently.",
        limitation: "Two readers may temporarily disagree.",
        failure: "A separated replica can serve stale data under this policy.",
        performance: "Local reads avoid a remote coordination round trip.",
        use: "Product descriptions that tolerate delayed updates.",
        tradeoff:
          "Define acceptable staleness and how readers recover freshness.",
      },
    ],
  },
  {
    topic: "Leader-based vs leaderless replication",
    workload:
      "Write one product to a three-node cluster, then lose one replica. Compare a single leader with one follower acknowledgement against a leaderless W=2, R=2 policy.",
    outcome:
      "Both can survive some single-node failures. Leader loss requires a safe leadership transition in the first design. Overlapping quorums in the second still need correct version handling.",
    designs: [
      {
        name: "Leader-based",
        nodes: {
          left: "Client",
          middle: "Leader",
          upperRight: "Follower A",
          lowerRight: "Follower B",
        },
        hops: [
          ["left", "middle", "Write · leader orders the change"],
          ["middle", "upperRight", "Replicate · A acknowledges"],
          ["middle", "lowerRight", "Replicate · B may lag"],
          ["middle", "left", "Ack · durable on two nodes"],
        ],
        advantage: "One ordered log simplifies conflicting writes.",
        limitation: "The leader can bottleneck a hot partition.",
        failure: "Fence the old leader before accepting competing writes.",
        performance:
          "Write latency includes the required follower acknowledgement.",
        use: "Systems needing an ordered write path per key range.",
        tradeoff: "Leader management buys simpler write ordering.",
      },
      {
        name: "Leaderless",
        nodes: {
          left: "Coordinator",
          upper: "Node A",
          middle: "Node B",
          lower: "Node C",
        },
        hops: [
          ["left", "upper", "Write · store version at A"],
          ["left", "middle", "Write · second acknowledgement at B"],
          ["left", "lower", "Write · send to C independently"],
          ["middle", "left", "Read quorum · reconcile versions from two nodes"],
        ],
        advantage: "Any suitable coordinator can arrange a write.",
        limitation: "Concurrent versions require a resolution policy.",
        failure: "Two reachable replicas can satisfy ordinary quorums.",
        performance: "Operations wait for enough replica replies.",
        use: "Replicated key-value data with explicit conflict handling.",
        tradeoff:
          "Avoid leadership changes at the cost of version reconciliation.",
      },
    ],
  },
  {
    topic: "Cache-aside vs write-through",
    workload:
      "A seller changes a price and a shopper immediately reads it. Assume the old key is cached and each required storage operation succeeds.",
    outcome:
      "Invalidating a cache-aside key makes the next read refill from storage. A successful write-through can make the updated price available on that next cache lookup.",
    designs: [
      {
        name: "Cache-aside",
        nodes: {
          left: "Client",
          middle: "Catalog API",
          upperRight: "PostgreSQL",
          lowerRight: "Redis",
        },
        hops: [
          ["left", "middle", "HTTPS · change price"],
          ["middle", "upperRight", "SQL · commit new price"],
          ["middle", "lowerRight", "Redis DEL · invalidate old copy"],
          ["middle", "upperRight", "Next miss · read committed price"],
          ["middle", "lowerRight", "Redis SET · refill"],
        ],
        advantage: "Cache only products with observed read demand.",
        limitation: "Concurrent fills can race with invalidation.",
        failure: "A missed invalidation can leave the old value until expiry.",
        performance: "The first read after removal pays the miss penalty.",
        use: "Read-heavy catalogs with a long cold tail.",
        tradeoff:
          "Keep writes simple while managing stale copies and cold reads.",
      },
      {
        name: "Write-through",
        nodes: { left: "Client", middle: "Cache layer", right: "PostgreSQL" },
        hops: [
          ["left", "middle", "Write · update product through cache"],
          ["middle", "right", "SQL · persist new price"],
          ["right", "middle", "Commit · install new cached value"],
          ["middle", "left", "Ack · cache and database updated"],
        ],
        advantage: "Successful writes prepare the next cached read.",
        limitation: "Unpopular written keys can consume cache space.",
        failure:
          "A partial write needs repair or invalidation before acknowledgement.",
        performance: "Writes wait for cache work and durable storage.",
        use: "Frequently reread keys with a controlled write path.",
        tradeoff: "Move cache population work onto the write path.",
      },
    ],
  },
  {
    topic: "Queue vs publish-subscribe",
    workload:
      "One price-change event arrives. Search indexing and analytics each need to process every event. Assume durable subscriptions and at-least-once delivery.",
    outcome:
      "One competing-consumer queue gives the event to one worker per successful processing attempt. Separate durable subscriptions let both applications consume independently.",
    designs: [
      {
        name: "Work queue",
        nodes: {
          left: "Producer",
          middle: "Queue",
          upperRight: "Worker A",
          lowerRight: "Worker B",
        },
        hops: [
          ["left", "middle", "Enqueue · price change"],
          ["middle", "upperRight", "Deliver · first worker receives event"],
          ["upperRight", "middle", "Ack · remove completed work"],
          [
            "middle",
            "lowerRight",
            "Next event · another worker can receive it",
          ],
        ],
        advantage: "Distribute a shared backlog across equivalent workers.",
        limitation:
          "One queue cannot independently replay work for each consumer role.",
        failure: "A lost acknowledgement may cause redelivery.",
        performance:
          "Add workers until the broker or downstream tier saturates.",
        use: "A pool of workers performing the same job.",
        tradeoff: "A single work-sharing group simplifies load distribution.",
      },
      {
        name: "Publish-subscribe",
        nodes: {
          left: "Producer",
          middle: "Topic",
          upperRight: "Search sub",
          lowerRight: "Analytics sub",
        },
        hops: [
          ["left", "middle", "Publish · one price change"],
          ["middle", "upperRight", "Subscription A · deliver to search"],
          ["middle", "lowerRight", "Subscription B · deliver to analytics"],
        ],
        advantage: "Add independent consumers without changing the producer.",
        limitation: "Retention and per-subscription progress need management.",
        failure: "Analytics can fall behind while search keeps consuming.",
        performance: "Fan-out increases total delivery and processing work.",
        use: "Many consumers derive different results from each event.",
        tradeoff:
          "Independent consumption requires storage and lag monitoring.",
      },
    ],
  },
  {
    topic: "Single-region vs multi-region",
    workload:
      "Customers in two distant regions browse a read-heavy catalog. Sellers write to one primary. A regional network outage separates the regions.",
    outcome:
      "A surviving second region can serve replicated catalog reads if routing and dependencies are also independent. Writes to the isolated primary still require an explicit recovery policy.",
    designs: [
      {
        name: "Single region",
        nodes: {
          left: "Shopper",
          middle: "Region A API",
          right: "Region A DB",
        },
        hops: [
          ["left", "middle", "HTTPS · route all reads to A"],
          ["middle", "right", "SQL · fetch current record"],
        ],
        advantage: "Fewer places to coordinate deployment and data.",
        limitation: "Distant shoppers pay inter-region network delay.",
        failure: "A regional outage can remove the entire serving path.",
        performance: "Local app-to-database traffic stays within the region.",
        use: "A regional audience with moderate recovery requirements.",
        tradeoff: "Multiple zones cover some failures inside one region.",
      },
      {
        name: "Multi-region reads",
        nodes: {
          left: "Shopper B",
          upper: "API in B",
          lower: "Primary A",
          right: "Replica B",
        },
        hops: [
          ["left", "upper", "HTTPS · route to nearby B"],
          ["upper", "right", "SQL · read local replica"],
          ["lower", "right", "Replication · copy committed changes from A"],
        ],
        advantage: "Read locally and isolate some regional faults.",
        limitation:
          "Deployment, data residency, and failover are more complex.",
        failure: "Region B can serve stale reads while A is unreachable.",
        performance:
          "Lower distant-read latency adds replication bandwidth cost.",
        use: "Global readers with an explicit freshness budget.",
        tradeoff:
          "Spend on duplicate infrastructure and cross-region coordination.",
      },
    ],
  },
];

const coordinates: Record<Place, [number, number]> = {
  left: [39, 55],
  middle: [137, 55],
  right: [235, 55],
  upper: [137, 16],
  lower: [137, 94],
  upperRight: [235, 16],
  lowerRight: [235, 94],
};

function DesignCard({ design, color }: { design: Design; color: string }) {
  const [step, setStep] = useState(0);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const active = design.hops[step];
  const links = design.hops.filter(
    ([a, b], i, all) =>
      all.findIndex(
        ([c, d]) => (a === c && b === d) || (a === d && b === c),
      ) === i,
  );
  const facts = [
    ["Advantage", design.advantage],
    ["Limitation", design.limitation],
    ["Failure behavior", design.failure],
    ["Performance", design.performance],
    ["Use case", design.use],
    ["Trade-off", design.tradeoff],
  ];

  function line(a: Place, b: Place, highlighted: boolean) {
    const [x1, y1] = coordinates[a];
    const [x2, y2] = coordinates[b];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const inset = Math.min(36 / Math.abs(dx), 11 / Math.abs(dy));
    return (
      <line
        key={a + b}
        x1={x1 + dx * inset}
        y1={y1 + dy * inset}
        x2={x2 - dx * inset}
        y2={y2 - dy * inset}
        stroke={highlighted ? color : "currentColor"}
        opacity={highlighted ? 1 : 0.28}
        strokeWidth={highlighted ? 2 : 1}
        markerEnd={highlighted ? "url(#" + id + ")" : undefined}
      />
    );
  }

  return (
    <article
      style={{
        minWidth: 0,
        border: "1px solid color-mix(in srgb,currentColor 22%,transparent)",
        borderRadius: 10,
        padding: "1rem",
      }}
    >
      <h4 style={{ marginTop: 0 }}>{design.name}</h4>
      <svg
        viewBox="0 0 274 111"
        width="100%"
        role="img"
        aria-label={design.name + " architecture. " + active[2]}
      >
        <defs>
          <marker
            id={id}
            viewBox="0 0 6 6"
            refX="5.6"
            refY="3"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M0 0L6 3L0 6z" fill={color} />
          </marker>
        </defs>
        {links.map(([a, b]) => line(a, b, false))}
        {line(active[0], active[1], true)}
        {Object.entries(design.nodes).map(([key, label]) => {
          const [x, y] = coordinates[key as Place];
          const selected = active[0] === key || active[1] === key;
          return (
            <g key={key}>
              <rect
                x={x - 35}
                y={y - 10}
                width="70"
                height="20"
                rx="4"
                stroke={selected ? color : "currentColor"}
                fill={selected ? color : "currentColor"}
                fillOpacity=".1"
              />
              <text
                x={x}
                y={y + 3}
                textAnchor="middle"
                fill="currentColor"
                fontSize="9.3"
              >
                {label}
              </text>
            </g>
          );
        })}
      </svg>
      <p aria-live="polite" style={{ minHeight: "3em", marginBottom: 6 }}>
        <strong>
          {step + 1}/{design.hops.length}
        </strong>{" "}
        · {active[2]}
      </p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button
          type="button"
          aria-label={"Previous step in " + design.name}
          disabled={!step}
          onClick={() => setStep(step - 1)}
        >
          ← Back
        </button>
        <button
          type="button"
          aria-label={"Next step in " + design.name}
          disabled={step === design.hops.length - 1}
          onClick={() => setStep(step + 1)}
        >
          Step →
        </button>
      </div>
      <dl>
        {facts.map(([name, value]) => (
          <div key={name} style={{ marginTop: 12 }}>
            <dt>
              <strong>{name}</strong>
            </dt>
            <dd style={{ margin: 0 }}>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

const defaults = [0, 2, 4, 1, 0, 7, 5, 6, 8, 9];

export function LessonComparison({ unit }: { unit: Unit }) {
  const { actors, normal, changed, variation } = unit.mechanism;
  const scenarios = [{ name: "Normal execution", hops: normal }, { name: variation, hops: changed }];
  return (
    <div className="lessonComparison">
      {scenarios.map(({ name, hops }) => (
        <article key={name} className="panel">
          <h3>{name}</h3>
          <ol>
            {hops.map(([from, to, protocol, detail], i) => (
              <li key={i}>
                <strong>{actors[from]}{from !== to && " → " + actors[to]} · {protocol}</strong>
                <p>{detail}</p>
              </li>
            ))}
          </ol>
        </article>
      ))}
    </div>
  );
}

export default function Comparisons({ index }: { index: number }) {
  const [selected, setSelected] = useState(defaults[index] ?? 0);
  const pair = comparisons[selected];
  return (
    <div>
      <label style={{ display: "grid", gap: 6 }}>
        <strong>Compare two designs</strong>
        <select
          value={selected}
          onChange={(event) => setSelected(Number(event.target.value))}
        >
          {comparisons.map((comparison, i) => (
            <option key={comparison.topic} value={i}>
              {comparison.topic}
            </option>
          ))}
        </select>
      </label>
      <p>
        <strong>Shared workload</strong> · {pair.workload}
      </p>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 215px), 1fr))",
          gap: 12,
        }}
      >
        {pair.designs.map((design, i) => (
          <DesignCard
            key={design.name}
            design={design}
            color={i === 0 ? "#658ac8" : "#379782"}
          />
        ))}
      </div>
      <p>
        <strong>Case study outcome</strong> · {pair.outcome}
      </p>
    </div>
  );
}
