import { lesson, dial, code } from "./unit.ts";
export const caching = [
  lesson({
    slug: "cache-stampede",
    title: "Cache stampedes and request coalescing",
    overview:
      "A popular product expires while many shoppers request it at once. Coalescing lets one request refill the key while other requests share the result.",
    why: "An average hit ratio hides synchronized misses. A single key can overload storage during a short expiry window even when most other keys hit.",
    goals: [
      "Trace a refill leader and waiting readers",
      "Bound origin reads across independent cache clients",
    ],
    terms: ["Single flight", "Cache stampede", "TTL jitter"],
    internal:
      "On a miss, atomically register an in-flight promise for this key. The owner reads storage and publishes the result. Followers await the promise up to their deadlines. Resolve or reject all waiters and remove the promise on every exit. A process-local map only coordinates requests handled by that process.",
    production:
      "Limit waiters per key and bound origin calls. TTL jitter spreads expiry across different keys. It does not by itself coordinate simultaneous requests for the same key.",
    failure:
      "If the refill owner dies, followers need a timeout and a bounded recovery path. Serving a previously cached value may be acceptable for browsing and unsafe for checkout.",
    tradeoff:
      "Coalescing reduces duplicate origin work while coupling waiter latency to the leader. Stale-while-revalidate changes the freshness contract.",
    mechanism: {
      actors: ["Reader A", "Reader B", "Cache client", "Origin"],
      normal: [
        [0, 2, "Miss", "A registers the in-flight refill."],
        [2, 3, "Query", "Only the owner fetches the product."],
        [1, 2, "Join", "B finds the in-flight promise."],
        [3, 2, "Value", "Store the result and resolve the waiters."],
        [2, 0, "Response", "Return the new value."],
        [2, 1, "Response", "Return the same new value."],
      ],
      variation: "Independent cache clients",
      changed: [
        [0, 2, "Miss", "A owns a refill in its process."],
        [2, 3, "Query", "The first origin request starts."],
        [
          1,
          3,
          "Second query",
          "A separate process misses the same key and cannot join A.",
        ],
      ],
    },
    experiment: dial(
      "Independent app processes",
      "processes",
      1,
      30,
      8,
      "Simultaneous origin reads",
      "reads",
      (x) => x,
      "One cold key; each process receives a request before any refill completes. Each process coalesces locally.",
      12,
      "at most",
      6,
      "Explain how a shared refill lease changes the failure behavior.",
    ),
    quiz: [
      "Why does the origin still receive four reads with local coalescing?",
      [
        "Four processes each elected a local owner",
        "Every waiter must read twice",
        "The TTL is always zero",
      ],
      0,
      "Coordination is scoped to the in-flight map; independent processes have independent owners.",
    ],
    challenge:
      "Protect a hot key while keeping a slow refill from consuming all waiting slots.",
    takeaway: "Measure miss bursts and the scope of refill coordination.",
    exercise: code(
      "Elect a refill owner",
      "Return True only for the first caller for a key, adding the key to the active set. Assume serialized calls.",
      "own(active, key)",
      "if key in active:\n    return False\nactive.add(key)\nreturn True",
      [
        ['own({"A"},"A")', "False"],
        ['own(set(),"A")', "True"],
      ],
      "The check and registration must be atomic in a concurrent implementation.",
    ),
  }),
  lesson({
    slug: "cache-invalidation",
    title: "Versioned values and stale refills",
    overview:
      "An old database read can finish after a newer value has already been published. A version comparison keeps the late response from replacing the newer cached price.",
    why: "Deleting a key after a write does not cancel earlier reads. Out-of-order completion can reintroduce a stale price immediately after invalidation.",
    goals: [
      "Trace a racing read and write",
      "Specify the source of version order",
    ],
    terms: ["Version fence", "Invalidation", "Staleness"],
    internal:
      "A read starts at version 7. A seller commits version 8 and updates a cache watermark to 8. The earlier read returns afterward. The cache compares version and watermark in one atomic operation, refusing the refill at version 7. An empty cache entry alone cannot remember a newer version.",
    production:
      "Use a durable monotonic version per item and set an explicit lifetime for the watermark. Include the version in invalidation events and tolerate duplicates and reordering.",
    failure:
      "If a watermark expires while a delayed old refill remains in flight, the old value can return. A checkout path can revalidate against the authoritative price.",
    tradeoff:
      "Version checks add state and bookkeeping. Short TTLs simplify expiry but only bound staleness under specific timing assumptions.",
    mechanism: {
      actors: ["Reader", "Database", "Seller", "Cache"],
      normal: [
        [0, 1, "Read", "Start reading price v7."],
        [2, 1, "Commit", "Seller writes v8."],
        [2, 3, "Watermark", "Advance minimum acceptable version to 8."],
        [0, 3, "Refill v7", "Delayed v7 read completes."],
        [3, 3, "Reject", "Atomic check prevents regression below v8."],
      ],
      variation: "Unconditional refill",
      changed: [
        [0, 1, "Read", "Read v7 before the write."],
        [2, 1, "Commit", "Commit v8 and invalidate the cache."],
        [0, 3, "SET v7", "Delayed reader fills the empty key with v7."],
        [
          3,
          0,
          "Stale hit",
          "A subsequent reader observes the regressed value.",
        ],
      ],
    },
    experiment: dial(
      "Stale window",
      "s",
      0,
      30,
      6,
      "Potential stale reads",
      "reads",
      (x) => 80 * x,
      "One hot key receives 80 reads/s continuously during one stale interval. No refresh occurs inside that window.",
      8,
      "at most",
      240,
      "Explain why a version watermark can prevent the race even with a long TTL.",
    ),
    quiz: [
      "What must survive a cache deletion to reject an older refill?",
      [
        "A larger connection pool",
        "A version fence or equivalent authoritative check",
        "Only the key name",
      ],
      1,
      "An empty slot cannot distinguish a legitimate first fill from a delayed stale fill.",
    ],
    challenge:
      "Choose a tolerated stale window and design the atomic refill predicate.",
    takeaway: "Invalidation must account for work already in flight.",
    exercise: code(
      "Fence a cache refill",
      "Return whether a candidate version may be stored when a minimum version is known.",
      "can_fill(candidate, minimum)",
      "return candidate >= minimum",
      [
        ["can_fill(7,8)", "False"],
        ["can_fill(8,8)", "True"],
      ],
      "A newer watermark excludes an older candidate.",
    ),
  }),
];
export const reliability = [
  lesson({
    slug: "error-budget",
    title: "Availability objectives and error budgets",
    overview:
      "A catalog promises successful reads over a measurement window. Define exactly which requests count, then translate that promise into an error budget.",
    why: "Averages can hide a short incident with many failures. An objective makes decisions about rollout risk and recovery measurable.",
    goals: [
      "Define a request-based availability indicator",
      "Calculate the budget consumed by a bad rollout",
    ],
    terms: ["SLI", "SLO", "Error budget"],
    internal:
      "Define a good event at the customer boundary, for example a valid catalog response within 300 ms. Count good events and all eligible events over the same window. With one million eligible reads and a 99.9% objective, at most 1,000 can be bad. A failure should only be counted once even if it also times out.",
    production:
      "Describe exclusions and test the measurement pipeline. Break down impact by region and operation. Use both fast and slow windows to avoid responding only after a whole monthly budget is gone.",
    failure:
      "Counting only completed requests hides dropped requests and timeouts. Measuring a proxy-generated 200 without validating its body may count an unusable response as good.",
    tradeoff:
      "A tighter objective can drive expensive redundancy. A loose aggregate objective can hide persistent poor experience for a small tenant.",
    mechanism: {
      actors: ["Shopper", "Catalog edge", "SLI counter", "Release owner"],
      normal: [
        [0, 1, "Read", "Send one eligible request."],
        [1, 2, "Outcome", "Record response usability and elapsed time."],
        [
          2,
          2,
          "Aggregate",
          "Add one eligible event and classify it as good or bad.",
        ],
        [
          2,
          3,
          "Budget",
          "Compare bad events in the window with the allowed count.",
        ],
      ],
      variation: "Timeout invisible at backend",
      changed: [
        [0, 1, "Timeout", "The shopper gives up at the edge."],
        [1, 2, "Bad event", "Record the timeout at the customer boundary."],
        [
          2,
          3,
          "Alert",
          "Include it even if the internal service later completes.",
        ],
      ],
    },
    experiment: dial(
      "Bad reads during rollout",
      "reads",
      0,
      1000,
      150,
      "Budget consumed",
      "%",
      (x) => x / 10,
      "One million eligible reads and a 99.9% objective give 1,000 allowed bad reads. Consider rollout errors alone.",
      250,
      "at most",
      20,
      "Explain how prior incidents change the remaining budget.",
    ),
    quiz: [
      "Which denominator belongs in this request-based SLI?",
      [
        "Only 200 responses",
        "All eligible customer requests in the same window",
        "Only requests logged by healthy replicas",
      ],
      1,
      "The numerator and denominator must represent the same customer-facing population.",
    ],
    challenge:
      "Choose a rollout stop threshold and describe the customer events included in it.",
    takeaway:
      "An availability number is meaningful only with an explicit population, success definition and window.",
    exercise: code(
      "Count bad-event allowance",
      "Given integer eligible requests and an allowed error fraction in parts per million, return the whole number of allowable bad requests.",
      "allowance(requests, ppm)",
      "return requests * ppm // 1_000_000",
      [
        ["allowance(1000000,1000)", "1000"],
        ["allowance(99,1000)", "0"],
      ],
      "Round down when counting allowable events.",
    ),
  }),
  lesson({
    slug: "recovery-drill",
    title: "Restore drills, RPO, and RTO",
    overview:
      "A backup exists, but can the team restore a usable catalog before the recovery deadline? Run the steps in operational order and distinguish lost data from elapsed downtime.",
    why: "Replication can quickly copy a mistaken deletion. Recovery requires a known-good starting point and a rehearsed path to resume service.",
    goals: [
      "Separate recovery time from recovery point",
      "Budget the stages of a restore drill",
    ],
    terms: ["RPO", "RTO", "Point-in-time recovery"],
    internal:
      "Select a backup and a target immediately before the bad change. Restore the base snapshot, replay verified log up to the target, and validate business invariants before switching reads. The time to finish is distinct from the age of the restored business state.",
    production:
      "Keep copies in independent failure domains. Exercise restore credentials and keys, verify log continuity, and time validation and client cutover as well as data transfer.",
    failure:
      "A gap in the log archive can leave a healthy base backup unable to reach the chosen point. Recover to the last verified point and quantify the lost interval.",
    tradeoff:
      "More frequent snapshots shorten replay but increase storage and I/O. A warm standby can shorten recovery time while still replicating logical corruption.",
    mechanism: {
      actors: ["Operator", "Backup", "Log archive", "Restored DB"],
      normal: [
        [0, 1, "Select", "Select a verified base snapshot."],
        [1, 3, "Restore", "Copy data files into an isolated environment."],
        [2, 3, "Replay", "Apply the contiguous log through the chosen target."],
        [0, 3, "Validate", "Check record counts and known orders."],
        [0, 0, "Cutover", "Reopen traffic after validation."],
      ],
      variation: "Missing log segment",
      changed: [
        [1, 3, "Restore", "Base snapshot is readable."],
        [2, 3, "Gap", "The next required log segment is absent."],
        [
          0,
          0,
          "Decision",
          "Report last recoverable point before routing any traffic.",
        ],
      ],
    },
    experiment: dial(
      "Snapshot size",
      "GiB",
      1,
      100,
      20,
      "Recovery duration",
      "min",
      (x) => 5 + x / 2,
      "Restore 2 GiB/min. Replay, validation and cutover take five additional minutes combined. Ignore parallelism.",
      30,
      "at most",
      20,
      "State which recovery-point requirement this time model does not address.",
    ),
    quiz: [
      "Restoring in 12 minutes to a state 3 hours old establishes what?",
      [
        "Both recovery objectives are automatically met",
        "No data was lost",
        "Recovery duration and recovered data age are distinct",
      ],
      2,
      "Compare each observed measure with its own recovery objective.",
    ],
    challenge:
      "Fit a restore into a 20-minute recovery budget and identify the evidence needed to validate the recovery point.",
    takeaway: "Measure recovery by restoring and validating business data.",
    exercise: code(
      "Check both recovery objectives",
      "Return True only if observed restore duration and observed data loss are both within their respective limits, in minutes.",
      "recovered(duration, loss, rto, rpo)",
      "return duration <= rto and loss <= rpo",
      [
        ["recovered(12,180,20,5)", "False"],
        ["recovered(20,5,20,5)", "True"],
      ],
      "Check each measurement in its own dimension.",
    ),
  }),
];
