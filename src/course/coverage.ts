import { worked } from "./worked.ts";
import { code, dial } from "./unit.ts";

// Lessons that close common system design syllabus gaps: API contracts, edge
// routing, probabilistic structures, data-model choice, cross-service
// transactions, leaderless replication, event sourcing, logging and two
// classic interview cases. Each is placed in an existing module by catalog.ts.

export const apiContracts = worked({
  slug: "api-contracts",
  title: "API design · Resources, pagination, and versioning",
  overview:
    "A mobile app lists catalog products and a partner integration pages through two million of them while prices keep changing. Design a contract both clients can rely on for years.",
  why: "An API outlives the code behind it. A page that skips or repeats products, a retry that creates a second order, or a renamed field that crashes an old app is a contract bug, not a server bug.",
  inside:
    "Name resources and let methods carry meaning: GET is safe, PUT and DELETE are idempotent, and POST is not unless the client sends an Idempotency-Key that the server stores with the result. OFFSET pagination makes the database read and discard every earlier row, and inserts shift later pages so a reader sees duplicates or gaps. Keyset (cursor) pagination returns an opaque cursor that encodes the last sort key and ID; the next query asks for rows strictly after it, using an index on (sort key, id). For a partner sync, sort by (updated_at, id) ascending: a product whose price changes mid-sync moves behind the cursor and is delivered again later, which is what a sync wants. Additive changes such as a new optional field are compatible when clients ignore unknown fields. Removing or renaming a field needs a new version or a deprecation window.",
  operate:
    "Publish an OpenAPI or protobuf schema and check compatibility in CI. Return one error shape with a stable machine-readable code. Track requests by client version so you know when a deprecated version can be switched off. Cap page size on the server.",
  failure:
    "The app lists products newest first. A shopper reads page 40 with OFFSET while a new product is published. It lands at position one, every row moves down a place, and the last product of page 40 appears again as the first product of page 41. A deleted product does the opposite and one row is silently skipped. A deep OFFSET query also slows down as page numbers grow.",
  trade:
    "Offset pages allow jumping to page N and showing a total. Cursors give stable, index-friendly pages but only move forward or back. Versioning in the URL is explicit and cache-friendly; header-based versioning keeps URLs stable but is easier to forget.",
  terms: ["Idempotency key", "Keyset pagination", "Backward compatibility"],
  goals: [
    "Choose method semantics that make retries safe",
    "Explain why OFFSET pages drift and slow down",
    "Classify a schema change as compatible or breaking",
  ],
  actors: ["Partner client", "Catalog API", "PostgreSQL"],
  normal: [
    [0, 1, "GET /products?limit=50", "Request the first page sorted by (updated_at, id)."],
    [1, 2, "Index range scan", "Read 50 rows from the start of the index."],
    [1, 0, "200 + next cursor", "Return rows and an opaque cursor for the last (updated_at, id)."],
  ],
  variation: "Offset pagination under concurrent inserts",
  alternate: [
    [0, 1, "GET ?sort=newest&page=41", "Ask for rows 2001–2050 by position."],
    [1, 2, "OFFSET 2000", "Read and discard 2000 rows after a new row has shifted every position."],
    [1, 0, "Duplicate row", "The last row of page 40 is returned again."],
  ],
  experiment: dial(
    "Page number with OFFSET",
    "page",
    1,
    2000,
    20,
    "Rows read to serve the page",
    "rows",
    (p) => 50 * p,
    "Fifty rows per page. OFFSET reads and discards every earlier row; a keyset query reads only the 50 rows it returns.",
    400,
    "at most",
    5000,
    "State the deepest page you would allow with OFFSET and what you would offer partners instead.",
  ),
  quiz: [
    "A client retries POST /orders after a timeout. What prevents a duplicate order?",
    [
      "Switching the endpoint to GET",
      "An Idempotency-Key stored with the first result and replayed on retry",
      "A shorter client timeout",
    ],
    1,
    "The server recognises the repeated key and returns the stored outcome instead of creating a second order.",
  ],
  exercise: code(
    "Serve a keyset page",
    "rows is sorted ascending by (sort_key, id) tuples. Return at most limit rows strictly after the cursor `after`. None means start from the beginning.",
    "page(rows, after, limit)",
    "later = [r for r in rows if after is None or r > after]\nreturn later[:limit]",
    [
      ["page([(1,'a'),(2,'b'),(3,'c')], None, 2)", "[(1,'a'),(2,'b')]"],
      ["page([(1,'a'),(2,'b'),(3,'c')], (2,'b'), 2)", "[(3,'c')]"],
      ["page([(1,'a'),(1,'b')], (1,'a'), 5)", "[(1,'b')]"],
      ["page([], None, 5)", "[]"],
    ],
    "Compare whole tuples so rows with the same sort key are ordered by ID.",
  ),
  challenge:
    "Write the contract for GET /products and POST /orders: method semantics, pagination, error shape, and the steps to remove a field without breaking an app that was installed two years ago.",
  summary:
    "Make retries safe with method semantics and idempotency keys, page with cursors, and evolve schemas only additively within a version.",
  supplement: ["RFC 9110 · HTTP Semantics", "https://www.rfc-editor.org/rfc/rfc9110"],
});

export const serviceEdge = worked({
  slug: "service-edge",
  title: "Service discovery, API gateways, and CDNs",
  overview:
    "Catalog instances come and go during deploys and autoscaling. Shoppers worldwide load the same product images. Decide how requests find a healthy instance and which responses never reach the origin.",
  why: "Hard-coded addresses break on the first redeploy. Sending every image request across an ocean to the origin wastes latency and capacity that an edge cache could absorb.",
  inside:
    "Instances register with a registry (Consul, etcd or platform endpoints) and renew a heartbeat; clients or a proxy read the current healthy set through DNS or a watch. An API gateway is the single ingress: it terminates TLS, authenticates, applies rate limits, assigns a request ID and routes by path. Keep business logic out of it. A CDN caches responses at edge locations keyed by URL plus any Vary headers. Cache-Control s-maxage sets the edge lifetime, stale-while-revalidate hides refresh latency, and an origin shield collapses misses from many edges into one origin request. Versioned asset URLs avoid purges.",
  operate:
    "Measure edge hit ratio, origin request rate and registry propagation delay. Run the gateway as a horizontally scaled, stateless tier with its own SLO. Mark personalised responses Cache-Control: private.",
  failure:
    "A crashed instance stays in the registry until its 30-second TTL expires, so the gateway keeps sending it traffic. A product page cached without Vary: Cookie or private serves one shopper's basket to the next shopper.",
  trade:
    "Client-side discovery removes a hop but puts routing logic in every client; a proxy or mesh centralises it at the cost of another component. Long edge lifetimes cut origin load but delay price corrections unless you can purge or version URLs.",
  terms: ["Service registry", "API gateway", "Origin shield"],
  goals: [
    "Trace how a request reaches a healthy instance",
    "Separate gateway concerns from service logic",
    "Size origin load from an edge hit ratio",
  ],
  actors: ["Shopper", "CDN edge", "API gateway", "Registry", "Catalog instance"],
  normal: [
    [0, 1, "GET /img/42.v7.webp", "Edge holds a fresh copy and answers locally."],
    [0, 2, "GET /api/products/42", "Gateway authenticates and assigns a request ID."],
    [2, 3, "Resolve catalog", "Registry returns instances with fresh heartbeats."],
    [2, 4, "Route", "Forward to a healthy instance."],
  ],
  variation: "An instance crashes between heartbeats",
  alternate: [
    [4, 3, "Heartbeat stops", "The registry still lists it until the TTL expires."],
    [2, 4, "Route to dead host", "Connection fails; the gateway retries another instance."],
    [3, 2, "Deregister", "After the TTL the set shrinks and errors stop."],
  ],
  experiment: dial(
    "Edge hit ratio",
    "%",
    0,
    99,
    60,
    "Origin requests per second",
    "req/s",
    (h) => 20000 * (1 - h / 100),
    "20,000 image and page requests per second reach the edges. Every miss goes to the origin; no origin shield.",
    95,
    "at most",
    2000,
    "Explain how an origin shield changes this number when 40 edges miss on the same new image.",
  ),
  quiz: [
    "Where should per-tenant rate limiting and token validation run?",
    ["In the CDN cache key", "At the API gateway, before requests reach services", "Inside the service registry"],
    1,
    "The gateway sees every request once and can reject it before it consumes service capacity.",
  ],
  exercise: code(
    "Return the routable instances",
    "instances is a list of (address, last_heartbeat_seconds). Return the sorted addresses whose heartbeat is at most ttl seconds old at time now.",
    "routable(instances, now, ttl)",
    "return sorted(addr for addr, seen in instances if now - seen <= ttl)",
    [
      ["routable([('b',95),('a',60)], 100, 30)", "['b']"],
      ["routable([('b',95),('a',70)], 100, 30)", "['a','b']"],
      ["routable([], 100, 30)", "[]"],
    ],
    "A heartbeat exactly ttl seconds old is still valid.",
  ),
  challenge:
    "Draw the edge for a global catalog: which paths the CDN caches and for how long, what the gateway enforces, and how a deploy removes old instances without failed requests.",
  summary:
    "Discovery tracks which instances are alive, the gateway enforces cross-cutting rules once, and the CDN keeps cacheable traffic away from the origin.",
});

export const sketches = worked({
  slug: "probabilistic-sketches",
  title: "Bloom filters, HyperLogLog, and count-min sketches",
  overview:
    "The catalog needs to skip disk reads for keys that don't exist, count distinct daily visitors, and find trending products, without storing every key or visitor.",
  why: "Exact answers need memory proportional to the data. A small, mergeable sketch with a known error bound is often the only way to answer these at scale.",
  inside:
    "A Bloom filter sets k hashed bit positions per key in an m-bit array. A lookup that finds any bit unset proves absence; all bits set means maybe present. False positives fall as bits per key rise, and there are no false negatives, so LSM stores keep one per SSTable to skip files. HyperLogLog hashes each item, uses the leading-zero run to update one of m registers, and estimates the distinct count with about 1.04/√m relative error; registers merge by maximum. A count-min sketch keeps d rows of w counters; each item increments one counter per row and the estimate is the minimum, which can overcount but never undercount.",
  operate:
    "Size Bloom filters from the expected key count and target false-positive rate, and rebuild when the set grows well past that count. Merge HyperLogLog sketches per hour into per-day totals. Pair a count-min sketch with a small heap to track top-K.",
  failure:
    "A Bloom filter sized for one million keys receives ten million, its false-positive rate climbs toward 100%, and every miss reads disk again. A plain Bloom filter cannot delete a key without risking false negatives.",
  trade:
    "Sketches trade exactness for fixed memory and easy merging. Use them where a small, bounded error is acceptable, never for balances or inventory counts.",
  terms: ["Bloom filter", "HyperLogLog", "Count-min sketch"],
  goals: [
    "Predict a Bloom filter's false-positive rate from its size",
    "Explain why each sketch errs in only one direction",
    "Pick a sketch for a membership, cardinality or frequency question",
  ],
  actors: ["Reader", "Bloom filter", "SSTable on disk"],
  normal: [
    [0, 1, "Lookup sku-9", "Check k bit positions in memory."],
    [1, 0, "Bit unset", "The key is definitely absent; skip this file."],
    [0, 1, "Lookup sku-4", "All k bits set: maybe present."],
    [1, 2, "Read block", "Read disk only for possible matches."],
  ],
  variation: "Filter overfilled",
  alternate: [
    [0, 1, "Lookup absent key", "Ten times the planned keys have set most bits."],
    [1, 2, "False positive", "Every bit happens to be set; read disk anyway."],
    [2, 0, "Not found", "Disk I/O was spent for nothing."],
  ],
  experiment: dial(
    "Bits per key",
    "bits",
    1,
    20,
    5,
    "False-positive rate",
    "%",
    (b) => 100 * 0.6185 ** b,
    "Uses the optimal number of hash functions for each size, where the rate is about 0.6185 raised to bits per key.",
    10,
    "at most",
    1,
    "Compute the memory for 100 million keys at your chosen rate and compare it with storing the keys.",
  ),
  quiz: [
    "A Bloom filter answers 'present'. What do you know?",
    ["The key is definitely stored", "The key may be stored; check the source to be sure", "The key was deleted"],
    1,
    "Only a negative answer is certain.",
  ],
  exercise: code(
    "Estimate a count from a count-min sketch",
    "table is a list of rows of counters. columns[r] is the column the item hashes to in row r. Return the sketch estimate.",
    "estimate(table, columns)",
    "return min(row[c] for row, c in zip(table, columns))",
    [
      ["estimate([[3,1],[2,5]], [0,1])", "3"],
      ["estimate([[9,4,7],[2,8,1],[6,6,3]], [2,1,0])", "6"],
      ["estimate([[0]], [0])", "0"],
    ],
    "Collisions only add to counters, so the smallest one is closest to the truth.",
  ),
  challenge:
    "Design 'trending products in the last hour' for 50,000 views per second: which sketch, its width and depth, how windows rotate, and how you report top-20.",
  summary:
    "Sketches answer membership, cardinality and frequency in fixed memory, with errors that only go one way.",
});

export const dataModelChoice = worked({
  slug: "data-model-choice",
  title: "Choosing a data model · Relational, document, wide-column, graph, and search",
  overview:
    "The catalog now has product variants, a per-shopper activity timeline, 'bought together' links and full-text search. Decide which store serves each access pattern and which one is the source of truth.",
  why: "Each store is fast for the queries its layout was built for and slow or impossible for others. Picking by fashion instead of access pattern leads to migrations later.",
  inside:
    "Relational stores keep normalized rows, joins, constraints and transactions: prices, inventory and orders belong here. Document stores keep an aggregate that is read together, such as a product with its variants, as one record with a flexible schema, but cross-document joins are weak. Wide-column stores (Cassandra-style) group rows by partition key and sort them by clustering key; you design one table per query, which suits append-heavy timelines read newest-first. Graph stores make multi-hop traversals cheap. Search engines build inverted indexes for relevance-ranked text queries and are fed asynchronously from the source of truth, usually through CDC.",
  operate:
    "Start with one relational database and add a store only when a measured access pattern needs it. Name the source of truth for every field. Feed derived stores from the commit log, not from application dual writes, and monitor their lag.",
  failure:
    "A shopper's timeline uses user ID alone as the partition key, so a heavy user's partition grows without bound and every read hits one hot, oversized partition. Writing to PostgreSQL and the search index separately leaves them out of step after a crash between the writes.",
  trade:
    "Each extra store adds a failure mode, a consistency gap and an on-call skill. Some workloads fit one engine's extensions (JSONB, full-text, PostGIS) well enough to avoid a second system.",
  terms: ["Access pattern", "Partition key", "Source of truth"],
  goals: [
    "Match an access pattern to a storage model",
    "Bound a wide-column partition with a time bucket",
    "Keep derived stores consistent with the source of truth",
  ],
  actors: ["Catalog API", "PostgreSQL", "CDC stream", "Search index"],
  normal: [
    [0, 1, "UPDATE product", "Commit the change in the source of truth."],
    [1, 2, "Commit log", "CDC publishes the committed row change."],
    [2, 3, "Reindex", "Search applies the change in commit order."],
    [0, 3, "Search 'trail shoe'", "Query the inverted index for ranked results."],
  ],
  variation: "Application dual write",
  alternate: [
    [0, 1, "UPDATE product", "PostgreSQL commits the new price."],
    [0, 0, "Crash", "The process dies before writing to search."],
    [0, 3, "Search", "Results show the old price until someone reindexes."],
  ],
  experiment: dial(
    "Months per timeline partition",
    "months",
    1,
    60,
    24,
    "Partition size for a heavy user",
    "MB",
    (m) => 3 * m,
    "200 events per day at 500 bytes each is about 3 MB per month. The partition key is (user, time bucket).",
    12,
    "at most",
    100,
    "Explain what a read of the last 50 events costs when it spans a bucket boundary.",
  ),
  quiz: [
    "Which workload most clearly suits a wide-column store?",
    [
      "Transfers that must debit and credit two accounts atomically",
      "A write-heavy activity timeline read by user, newest first",
      "Ad-hoc analyst queries joining six tables",
    ],
    1,
    "The partition key and clustering order match the one query the timeline needs.",
  ],
  exercise: code(
    "Bucket a timeline partition",
    "Given a user ID, a day 'YYYY-MM-DD' and a bucket size in months, return 'user:bucket' where bucket = (year*12 + month - 1) // months.",
    "partition_key(user, day, months)",
    "year, month = int(day[:4]), int(day[5:7])\nreturn f\"{user}:{(year * 12 + month - 1) // months}\"",
    [
      ["partition_key('u1','2026-01-15',1)", "'u1:24312'"],
      ["partition_key('u1','2026-12-31',12)", "'u1:2026'"],
      ["partition_key('u7','2027-01-01',12)", "'u7:2027'"],
    ],
    "Count months from year zero, then divide by the bucket size.",
  ),
  challenge:
    "For each catalog feature (product page, cart, order history, timeline, search, recommendations) name the store, the source of truth, and how derived copies are kept current.",
  summary:
    "Choose stores by access pattern, keep one source of truth per fact, and feed derived stores from the commit log.",
});

export const distributedTransactions = worked({
  slug: "distributed-transactions",
  title: "Distributed transactions · Two-phase commit, sagas, and the outbox",
  overview:
    "Checkout now spans Orders, Payments and Inventory, each with its own database. A shopper must never be charged for stock that was never reserved.",
  why: "A single database transaction can't cover three services. Without a protocol, a crash between steps leaves money taken and no order, or an order with no stock.",
  inside:
    "Two-phase commit: a coordinator asks every participant to prepare; each durably records a yes vote and holds its locks; then the coordinator records and sends commit or abort. If the coordinator fails after prepare, participants stay in doubt and keep their locks. A saga runs a sequence of local transactions, each with a compensating action (release stock, refund). It is coordinated by an orchestrator or by events. Sagas give up isolation, so intermediate states such as PENDING must be visible and safe. The transactional outbox writes the state change and an event row in one local transaction; a relay publishes the row at least once and consumers deduplicate by event ID.",
  operate:
    "Persist saga state and make every step and compensation idempotent. Alert on sagas stuck in a step past their deadline. Measure outbox relay lag and publish failures.",
  failure:
    "The order service commits, then crashes before publishing OrderPlaced, so payment never starts. Publishing before committing is worse: the event goes out and the commit rolls back. Under 2PC, a coordinator crash after prepare leaves stock locked until it recovers.",
  trade:
    "2PC gives atomicity at the cost of blocking and tight coupling, so it suits a few participants inside one trust boundary. Sagas stay available and loosely coupled but require compensations and visible intermediate states.",
  terms: ["Two-phase commit", "Saga", "Transactional outbox"],
  goals: [
    "Explain why 2PC blocks when the coordinator fails",
    "Design compensations for a checkout saga",
    "Publish events reliably with an outbox",
  ],
  actors: ["Orchestrator", "Inventory", "Payments", "Orders"],
  normal: [
    [0, 1, "Reserve", "Inventory holds stock and records reservation R1."],
    [0, 2, "Charge", "Payments captures the amount with idempotency key K1."],
    [0, 3, "Confirm", "Orders moves from PENDING to CONFIRMED."],
  ],
  variation: "Payment declines after stock is reserved",
  alternate: [
    [0, 1, "Reserve", "Inventory holds stock."],
    [0, 2, "Charge fails", "Card declined; no money moved."],
    [0, 1, "Compensate", "Release reservation R1 and mark the order FAILED."],
  ],
  experiment: dial(
    "Services in the checkout",
    "services",
    1,
    10,
    3,
    "Chance every step succeeds on the first try",
    "%",
    (n) => 100 * 0.99 ** n,
    "Each service step succeeds independently 99% of the time. Any failure triggers retries or compensations.",
    3,
    "at least",
    95,
    "Explain what fraction of checkouts at 10,000 per minute will run at least one compensation.",
  ),
  quiz: [
    "Why write the event to an outbox table instead of publishing it after commit?",
    [
      "The outbox removes the need for consumers to deduplicate",
      "The state change and event commit atomically, so a crash can't lose the event",
      "Outbox events are delivered exactly once",
    ],
    1,
    "The relay may publish twice, but it can never publish an event whose state change rolled back.",
  ],
  exercise: code(
    "Plan saga compensations",
    "steps lists completed-or-attempted step names in order. Step index failed did not complete. Return 'undo-<name>' for every earlier step, most recent first.",
    "compensate(steps, failed)",
    "return ['undo-' + name for name in reversed(steps[:failed])]",
    [
      ["compensate(['reserve','charge','ship'], 2)", "['undo-charge','undo-reserve']"],
      ["compensate(['reserve','charge'], 0)", "[]"],
      ["compensate(['a','b','c'], 3)", "['undo-c','undo-b','undo-a']"],
    ],
    "Undo only steps that completed, in reverse order.",
  ),
  challenge:
    "Write the checkout saga as a state machine with each step, compensation, timeout and the states a shopper can see. Mark where the outbox sits in each service.",
  summary:
    "Use 2PC sparingly; for cross-service workflows use sagas with idempotent compensations and publish events through an outbox.",
  supplement: ["microservices.io · Saga pattern", "https://microservices.io/patterns/data/saga.html"],
});

export const leaderless = worked({
  slug: "leaderless-replication",
  title: "Leaderless replication · Hinted handoff, read repair, and anti-entropy",
  overview:
    "A Dynamo-style store keeps three replicas of each cart with no leader. One replica is down for an hour. Follow how writes still succeed and how the replicas converge afterwards.",
  why: "Leaderless stores stay writable through node failures, but only because several background mechanisms repair what quorums alone leave behind.",
  inside:
    "Any replica can coordinate a write to the N replicas that own a key and wait for W acknowledgements; reads wait for R. With a sloppy quorum, a write whose home replica is down goes to a substitute node, which keeps a hint and hands the data back when the owner returns. Read repair writes the newest version back to stale replicas seen during a read. Anti-entropy compares Merkle trees, hashes over key ranges, so two replicas exchange only ranges whose hashes differ. Gossip spreads membership and failure suspicion; each node contacts a random peer per round, so news reaches the cluster in about log₂N + ln N rounds. Concurrent writes are kept as siblings with version vectors or resolved by last-writer-wins.",
  operate:
    "Run anti-entropy repair more often than tombstones are purged. Monitor hint backlog, repair duration and sibling counts. Know whether your W + R > N promise survives sloppy quorums.",
  failure:
    "A delete writes a tombstone to two of three replicas. The third is down longer than the tombstone grace period, the tombstone is purged, and when the third replica returns anti-entropy copies the deleted item back. With sloppy quorums, W + R > N no longer guarantees that a read overlaps the latest write.",
  trade:
    "Leaderless replication keeps writes available through failures and avoids failover. It pushes conflict handling, repair scheduling and weaker read guarantees onto the application and operators.",
  terms: ["Sloppy quorum", "Hinted handoff", "Merkle tree"],
  goals: [
    "Trace a write that succeeds while a home replica is down",
    "Explain how Merkle trees limit repair traffic",
    "Recognise when a deleted item can come back",
  ],
  actors: ["Coordinator", "Replica A", "Replica B", "Replica C", "Substitute D"],
  normal: [
    [0, 1, "Write cart v5", "A acknowledges."],
    [0, 2, "Write cart v5", "B acknowledges; W=2 is met."],
    [0, 4, "Hinted write", "C is down, so D stores v5 with a hint for C."],
    [4, 3, "Handoff", "When C returns, D delivers v5 and drops the hint."],
  ],
  variation: "Tombstone purged before repair",
  alternate: [
    [0, 1, "Delete", "A stores a tombstone."],
    [0, 2, "Delete", "B stores a tombstone; C is still down."],
    [1, 1, "Purge", "The grace period passes; A and B drop the tombstone."],
    [3, 1, "Anti-entropy", "C's old item has no tombstone to lose to and is copied back."],
  ],
  experiment: dial(
    "Cluster nodes",
    "nodes",
    2,
    1000,
    50,
    "Expected gossip rounds to reach every node",
    "rounds",
    (n) => Math.log2(n) + Math.log(n),
    "Push gossip: each informed node tells one random peer per round. Expected rounds ≈ log₂N + ln N.",
    100,
    "at most",
    15,
    "Convert rounds to seconds for a one-second gossip interval and compare with your failure-detection target.",
  ),
  quiz: [
    "What does a Merkle tree save during anti-entropy?",
    [
      "It removes the need for replicas to store versions",
      "Replicas compare range hashes and transfer only ranges that differ",
      "It turns a sloppy quorum into a strict one",
    ],
    1,
    "Matching parent hashes prove whole ranges are identical without sending their keys.",
  ],
  exercise: code(
    "Find ranges to repair",
    "a and b are equal-length lists of leaf hashes. Group leaves into buckets of `width`. Return the bucket numbers whose leaves differ.",
    "stale_buckets(a, b, width)",
    "return [i // width for i in range(0, len(a), width) if a[i:i + width] != b[i:i + width]]",
    [
      ["stale_buckets(['x','y','z','w'], ['x','y','z','q'], 2)", "[1]"],
      ["stale_buckets(['x','y'], ['x','y'], 1)", "[]"],
      ["stale_buckets(['a','b','c'], ['z','b','y'], 1)", "[0,2]"],
    ],
    "Compare slices, not individual leaves, to mirror one level of the tree.",
  ),
  challenge:
    "Set N, W, R, the tombstone grace period and the repair interval for the cart store. Explain what a shopper sees if two devices edit the cart during a partition.",
  summary:
    "Leaderless stores stay writable by accepting writes anywhere and converge through hinted handoff, read repair and Merkle-tree anti-entropy.",
  supplement: [
    "DeCandia et al. · Dynamo: Amazon's highly available key-value store",
    "https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf",
  ],
});

export const eventSourcing = worked({
  slug: "event-sourcing-cqrs",
  title: "Event sourcing and CQRS · Rebuild state from facts",
  overview:
    "Inventory disputes keep asking 'how did stock reach zero?'. Store every stock change as an event, derive the current count from them, and serve reads from separate projections.",
  why: "Overwriting a row loses the history. Storing facts makes audits, replays and new read models possible after the fact.",
  inside:
    "Each aggregate has an append-only stream of events such as StockAdded or StockReserved, each with a version. Current state is a fold over the stream. Writes append with an expected version, so a concurrent writer gets a conflict instead of a lost update. Snapshots store a folded state at some version so loads replay only later events. CQRS separates the write model from read models: projections consume events asynchronously and build query-shaped views. Projections are disposable and can be rebuilt from the log. Old event shapes are upgraded on read by upcasters.",
  operate:
    "Track projection lag and return the written version so a client can wait for read-your-writes. Make projections idempotent by storing the last applied position. Never trigger external side effects such as emails during a replay.",
  failure:
    "A shopper reserves an item and the cart view still shows it available because the projection lags. A projection rebuild replays ReservationExpired events and re-sends thousands of emails because the handler had side effects.",
  trade:
    "Event sourcing gives a full audit trail and new views from old data, at the cost of eventual read consistency, schema evolution work and a steeper learning curve. Most services don't need it; use it where history is the product.",
  terms: ["Event stream", "Projection", "Optimistic concurrency"],
  goals: [
    "Derive state by folding events",
    "Detect concurrent writes with expected versions",
    "Bound load time with snapshots",
  ],
  actors: ["Inventory command", "Event store", "Projector", "Read model"],
  normal: [
    [0, 1, "Append @v7", "StockReserved is stored because the stream is at version 7."],
    [1, 2, "Subscribe", "Projector receives the event at position 8."],
    [2, 3, "Update view", "Available count drops and position 8 is recorded."],
  ],
  variation: "Concurrent reservation",
  alternate: [
    [0, 1, "Append @v7", "Another writer already appended version 8."],
    [1, 0, "Conflict", "Expected version 7 no longer matches."],
    [0, 1, "Reload and retry", "Fold events up to v8, re-check stock and append @v8."],
  ],
  experiment: dial(
    "Events since last snapshot",
    "events",
    0,
    5000,
    1000,
    "Aggregate load time",
    "ms",
    (e) => 2 + 0.05 * e,
    "2 ms to read the snapshot plus 0.05 ms to fetch and apply each later event.",
    1000,
    "at most",
    20,
    "Choose a snapshot interval and explain what changes when the event schema evolves.",
  ),
  quiz: [
    "Why can a projection be deleted and rebuilt?",
    ["It is the source of truth", "It is derived entirely from the event log", "It uses the same table as the write model"],
    1,
    "The log holds the facts; projections are views of them.",
  ],
  exercise: code(
    "Fold an inventory stream",
    "events is a list of (kind, quantity) with kinds 'added', 'reserved' and 'released'. Return (stock, version), where version is the number of events applied.",
    "replay(events)",
    "stock = 0\nfor kind, qty in events:\n    stock += -qty if kind == 'reserved' else qty\nreturn (stock, len(events))",
    [
      ["replay([])", "(0,0)"],
      ["replay([('added',5),('reserved',2)])", "(3,2)"],
      ["replay([('added',4),('reserved',3),('released',1)])", "(2,3)"],
    ],
    "Only reservations reduce stock.",
  ),
  challenge:
    "Design the inventory event schema, the projections for the product page and the warehouse dashboard, and how you rebuild a projection without double-sending notifications.",
  summary:
    "Store facts, fold them into state, guard appends with expected versions, and serve reads from rebuildable projections.",
  supplement: ["Martin Fowler · Event Sourcing", "https://martinfowler.com/eaaDev/EventSourcing.html"],
});

export const structuredLogging = worked({
  slug: "structured-logging",
  title: "Logging · Structured events, correlation, and retention",
  overview:
    "A checkout failed for one shopper ten minutes ago. Metrics show a small error rise and the trace was not sampled. Find the request in the logs.",
  why: "Logs keep the high-cardinality detail that metrics drop and that sampling removes from traces. Unstructured text is slow to search and easy to leak secrets into.",
  inside:
    "Emit one structured (JSON) event per meaningful action with stable field names: timestamp, level, service, route template, request_id, trace_id, tenant, outcome and duration. An agent ships events to a pipeline that buffers, parses, redacts and indexes them. Errors are always kept while successes can be sampled. Hot storage keeps recent days searchable and older data moves to cheaper object storage. Logging must never block the request path: write asynchronously to a bounded buffer and count what you drop.",
  operate:
    "Enforce a field schema and a redaction list in a shared library. Budget ingest per service. Alert when the pipeline drops events. Link from trace and exemplar to log by trace_id.",
  failure:
    "Debug logging is left on in the hot path, ingest triples, the pipeline applies backpressure and a synchronous logger stalls request threads. Logging the full request body writes card numbers and tokens to storage that a whole team can search.",
  trade:
    "More fields and less sampling make incidents easier to explain but raise storage and indexing cost. Indexing every field speeds search; keeping rarely queried fields unindexed in cheap storage saves money.",
  terms: ["Structured log", "Correlation ID", "Retention tier"],
  goals: [
    "Design a log event that can be joined with traces",
    "Estimate daily ingest from request rate",
    "Keep secrets out of logs",
  ],
  actors: ["Catalog API", "Log agent", "Pipeline", "Log store"],
  normal: [
    [0, 1, "JSON event", "Write request_id, trace_id, route and outcome to a bounded buffer."],
    [1, 2, "Ship", "Batch, compress and send."],
    [2, 3, "Redact and index", "Drop sensitive fields; index trace_id and route."],
  ],
  variation: "Debug logging floods the pipeline",
  alternate: [
    [0, 1, "30 lines per request", "Buffer fills faster than the agent drains it."],
    [1, 2, "Backpressure", "Pipeline throttles the agent."],
    [0, 0, "Drop and count", "Async logger drops new lines and records a dropped-events metric instead of blocking."],
  ],
  experiment: dial(
    "Log lines per request",
    "lines",
    1,
    50,
    10,
    "Daily ingest",
    "GB",
    (x) => (2000 * 86400 * x * 400) / 1e9,
    "2,000 requests per second, 400 bytes per line, no sampling or compression.",
    10,
    "at most",
    500,
    "Decide which lines to keep for successful requests and how sampling changes the number.",
  ),
  quiz: [
    "Which field lets you jump from a slow trace to its log lines?",
    ["The log level", "The trace_id written on every event", "The host's uptime"],
    1,
    "A shared identifier joins the two signals.",
  ],
  exercise: code(
    "Redact a log event",
    "Return a new dict where values of keys in sensitive are replaced with '[REDACTED]'. Leave the input unchanged.",
    "redact(event, sensitive)",
    "return {k: '[REDACTED]' if k in sensitive else v for k, v in event.items()}",
    [
      ["redact({'user':'u1','card':'4111'}, {'card'})", "{'user':'u1','card':'[REDACTED]'}"],
      ["redact({}, {'card'})", "{}"],
      ["redact({'route':'/p'}, set())", "{'route':'/p'}"],
    ],
    "Build a new dictionary rather than editing the original.",
  ),
  challenge:
    "Write the log schema for checkout, the redaction list, the sampling rule for successes, and the retention tiers with their cost per month.",
  summary:
    "Log structured, correlated events asynchronously, redact at the source, and budget ingest and retention like any other resource.",
  supplement: ["OpenTelemetry · Logs", "https://opentelemetry.io/docs/concepts/signals/logs/"],
});

export const proximityCase = worked({
  slug: "case-proximity",
  title: "Case study · Nearby stores with stock",
  overview:
    "Shoppers want 'pick up today' stores within 3 km that have the item in stock. There are 40,000 stores and 300 million SKU-store stock records. Design the proximity search.",
  why: "Scanning every store and computing distances does not scale. Geographic indexes turn 'near me' into a lookup over a handful of cells.",
  inside:
    "A geohash interleaves longitude and latitude bits into a base-32 string; a shared prefix means the same cell, and longer strings mean smaller cells. To search a radius, choose the longest precision whose cell is still at least as wide and tall as the radius, look up the shopper's cell plus its 8 neighbours, then filter candidates by exact (haversine) distance and rank. The 3×3 block then extends at least one cell width beyond the shopper in every direction. Cell width in kilometres shrinks with the cosine of latitude, so check the size at your northernmost market. Quadtrees split dense areas into smaller cells adaptively; S2 and H3 use hierarchical cells with more uniform shapes, and PostGIS offers GiST indexes. Store locations change rarely, so the geo index can be cached in memory; stock changes often, so check availability for the few candidates against the inventory service or cache.",
  operate:
    "Precompute store cells at several precisions. Cache per-cell store lists. Measure candidates per query and p99 latency in dense cities separately from rural areas.",
  failure:
    "Querying only the shopper's own cell misses a store 200 m away across a cell boundary. A downtown cell with 900 stores returns too many candidates, so use a finer precision or a quadtree there.",
  trade:
    "Geohash is simple and works in any key-value store but has uneven cell shapes and edge effects. Quadtrees adapt to density but need an in-memory structure. A spatial database index is easiest when the data already lives in PostgreSQL.",
  terms: ["Geohash", "Quadtree", "Haversine distance"],
  goals: [
    "Pick a geohash precision for a search radius",
    "Explain why neighbour cells are required",
    "Separate static location data from volatile stock data",
  ],
  actors: ["Shopper app", "Search API", "Geo index", "Inventory cache"],
  normal: [
    [0, 1, "Near (lat,lng), 3 km", "Request pickup stores for SKU 42."],
    [1, 2, "Cell + 8 neighbours", "Fetch stores in nine precision-5 cells, each about 4.9 km wide."],
    [1, 3, "Stock for candidates", "Batch-check 60 store-SKU pairs."],
    [1, 0, "Ranked stores", "Return stores within 3 km that have stock, nearest first."],
  ],
  variation: "Own cell only",
  alternate: [
    [1, 2, "Single cell", "Fetch stores only in the shopper's cell."],
    [2, 1, "Edge miss", "A store 200 m away sits in the neighbouring cell."],
    [1, 0, "Worse result", "A store 4 km away is shown as nearest."],
  ],
  experiment: dial(
    "Geohash length",
    "chars",
    1,
    9,
    3,
    "Cell width at the equator",
    "km",
    (p) => 40075 / 2 ** Math.ceil((5 * p) / 2),
    "Each character adds 5 bits, alternating longitude and latitude; longitude gets ceil(5p/2) bits. The 9-cell block covers the radius only if a cell is at least as wide as the radius.",
    6,
    "at least",
    3,
    "Find the longest geohash that still covers a 3 km radius, then repeat for Oslo at 60° N where cells are half as wide.",
  ),
  quiz: [
    "Why look up the 8 neighbouring cells?",
    [
      "Geohash strings are not unique",
      "A nearby store can sit just across a cell boundary",
      "Neighbours hold replicas of the same stores",
    ],
    1,
    "Being close in distance does not guarantee sharing a cell.",
  ],
  exercise: code(
    "Filter stores by distance",
    "stores is a list of (name, lat, lng). Return sorted names within km of (lat, lng) using the haversine formula with Earth radius 6371 km.",
    "within(stores, lat, lng, km)",
    "import math\ndef dist(a, b, c, d):\n    p1, p2 = math.radians(a), math.radians(c)\n    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2\n    return 2 * 6371 * math.asin(math.sqrt(h))\nreturn sorted(n for n, a, b in stores if dist(lat, lng, a, b) <= km)",
    [
      ["within([('a',0,0),('b',0,1)], 0, 0, 100)", "['a']"],
      ["within([('a',0,0),('b',0,1)], 0, 0, 120)", "['a','b']"],
      ["within([], 12.97, 77.59, 5)", "[]"],
    ],
    "One degree of longitude at the equator is about 111 km.",
  ),
  challenge:
    "Extend the design to delivery drivers who report their location every 4 seconds. Explain what changes in the index, its storage and its update path.",
  summary:
    "Index locations by cell, query the cell and its neighbours, filter by exact distance, and check volatile data only for the few candidates.",
});

export const crawlerCase = worked({
  slug: "case-web-crawler",
  title: "Case study · A polite web crawler",
  overview:
    "Crawl one billion supplier and marketplace pages a month to refresh catalog prices and specs. Respect every site's limits and avoid fetching the same content twice.",
  why: "A crawler is a distributed scheduler, a deduplication system and a good citizen at once. Getting politeness wrong gets you blocked; getting dedup wrong wastes most of your budget.",
  inside:
    "The URL frontier holds prioritised URLs and routes them into per-host queues so each host gets at most one connection and its crawl delay is respected. Fetchers resolve DNS through a cache, read robots.txt per host (cached), download pages and store raw content in object storage. Parsers extract links, normalise URLs (lowercase host, drop fragments and default ports) and check a seen-URL set, often a Bloom filter backed by a key-value store, before adding them to the frontier. Content fingerprints such as SimHash catch near-duplicate pages at different URLs. A recrawl scheduler revisits pages based on how often they change.",
  operate:
    "Partition the frontier by host hash so one worker owns each host's politeness state. Track pages per second, per-host error rates and frontier size. Cap depth and URLs per host to escape crawler traps.",
  failure:
    "A calendar page links to the next month forever and the frontier fills with one host's URLs. Without per-host queues, 200 fetchers hit one small supplier at once and it blocks the crawler's IP range.",
  trade:
    "Breadth-first discovery finds new sites; priority by importance and change rate spends the budget where freshness matters. Stricter politeness protects sites but needs many more hosts in flight to reach the same throughput.",
  terms: ["URL frontier", "Politeness", "Content fingerprint"],
  goals: [
    "Size crawler concurrency from a monthly target",
    "Enforce per-host politeness",
    "Deduplicate by URL and by content",
  ],
  actors: ["Frontier", "Fetcher", "Supplier site", "Parser", "Object storage"],
  normal: [
    [0, 1, "Next URL for host", "The host's delay has passed; hand out one URL."],
    [1, 2, "GET page", "Fetch with the crawler's user agent after checking robots.txt."],
    [1, 4, "Store raw", "Write the page and its fingerprint."],
    [3, 0, "New links", "Normalise, drop seen URLs and enqueue the rest."],
  ],
  variation: "Crawler trap",
  alternate: [
    [3, 0, "Next-month link", "The calendar produces a new URL on every page."],
    [0, 0, "Host queue grows", "One host dominates the frontier."],
    [0, 0, "Cap depth", "Stop at the per-host URL limit and deprioritise the pattern."],
  ],
  experiment: dial(
    "Hosts crawled concurrently",
    "hosts",
    1,
    5000,
    200,
    "Pages per second",
    "pages/s",
    (h) => h * 0.5,
    "Each host allows one request every 2 seconds. One billion pages a month is about 386 pages per second.",
    500,
    "at least",
    386,
    "Estimate fetcher connections and bandwidth at 100 KB per page for your answer.",
  ),
  quiz: [
    "Why route URLs into per-host queues?",
    [
      "To sort URLs alphabetically",
      "So each host's request rate and crawl delay can be enforced in one place",
      "Because DNS cannot resolve more than one host at a time",
    ],
    1,
    "Politeness is a per-host rule, so it needs per-host state.",
  ],
  exercise: code(
    "Normalise a crawled URL",
    "Lowercase the scheme and host, drop the fragment and any default port (80 for http, 443 for https), and use '/' for an empty path. Keep the query.",
    "normalize(url)",
    "from urllib.parse import urlsplit, urlunsplit\np = urlsplit(url)\nscheme = p.scheme.lower()\nhost = p.hostname or ''\nif ':' in host:\n    host = '[' + host + ']'\nport = p.port\nif port and not (scheme == 'http' and port == 80) and not (scheme == 'https' and port == 443):\n    host += ':' + str(port)\nreturn urlunsplit((scheme, host, p.path or '/', p.query, ''))",
    [
      ["normalize('HTTP://Example.com:80/a#x')", "'http://example.com/a'"],
      ["normalize('https://shop.io')", "'https://shop.io/'"],
      ["normalize('https://Shop.io:8443/p?q=1')", "'https://shop.io:8443/p?q=1'"],
      ["normalize('http://[2001:DB8::1]:80/x')", "'http://[2001:db8::1]/x'"],
    ],
    "urlsplit separates the parts; hostname is already lowercase.",
  ),
  challenge:
    "Design the frontier for 1 billion pages a month: partitioning, priority, politeness state, the seen-URL store and recrawl scheduling. Estimate storage for one month of raw pages.",
  summary:
    "A crawler is a prioritised, per-host-polite scheduler with URL and content deduplication in front of cheap raw storage.",
  supplement: ["RFC 9309 · Robots Exclusion Protocol", "https://www.rfc-editor.org/rfc/rfc9309"],
});
