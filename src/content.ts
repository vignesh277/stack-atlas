export interface Lesson {
  slug: string;
  title: string;
  overview: string;
  why: string;
  objectives: string[];
  internal: string;
  production: string;
  failure: string;
  tradeoff: string;
  question: string;
  choices: string[];
  correct: number;
  feedback: string;
  challenge: string;
  terms: string[];
  summary: string;
}

export const lessons: Lesson[] = [
  {
    slug: "single-server",
    title: "Single-server architecture",
    overview:
      "A shopper opens a product page. One machine runs the catalog application and its database. Follow the request from the browser to the product record and back.",
    why: "A new shop needs a reliable way to publish prices before it needs a fleet of servers. One host gives the team a small deployment to operate and a baseline for measuring what actually takes time.",
    objectives: [
      "Trace a product lookup from DNS to the response",
      "Identify which processes share a failure boundary",
      "Separate first-connection cost from a repeat request",
    ],
    internal:
      "On a cold visit, the browser asks a resolver for the catalog address. With HTTP/1.1 over HTTPS, it can then establish a TCP connection and negotiate TLS. The application receives GET /products/42, checks the input, looks up the row locally, and returns JSON. A later request can reuse the connection while it stays open. DNS resolution happens again only when a fresh lookup is needed.",
    production:
      "Record the request rate, response-time distribution, errors, and disk use before resizing the host. Keep database credentials outside the client and expose only the web endpoint. A restorable backup on independent storage protects against losing this disk. Practice restoring it and measure how long the shop stays offline.",
    failure:
      "Stopping the host removes the web process and its local database together. A cached DNS answer may still return the right address while every connection to the host times out. The recovery step is to restart or replace the host and restore its data if necessary.",
    tradeoff:
      "A local database avoids a network hop and keeps operational cost low. It competes with the app for CPU, memory, and disk. If resizing the whole host becomes expensive, measure each process separately to decide which component should move.",
    terms: ["DNS", "TLS", "Failure boundary"],
    question:
      "DNS returns the correct address just after the catalog host loses power. What happens to a new product lookup?",
    choices: [
      "The resolver can serve the product row.",
      "The connection to the catalog host fails.",
      "The browser automatically promotes a backup.",
    ],
    correct: 1,
    feedback:
      "DNS supplies an address. Only a reachable service at that address can answer the product request.",
    challenge:
      "Draw a box around everything lost during a host failure. Where would you put a backup so it survives that event?",
    summary:
      "One host can run several logical components. Trace the network path separately from the processes that share hardware.",
  },
  {
    slug: "separate-database",
    title: "Separate the application and database",
    overview:
      "Move the product rows to a private database host. The public API still looks the same to the shopper, but every price lookup now crosses a network boundary.",
    why: "An image-processing job on the web host can evict frequently used database pages from memory. Separating the tiers lets the team reserve memory for the database and tune application compute independently.",
    objectives: [
      "Distinguish logical tiers from physical hosts",
      "Calculate the cost of serial database calls",
      "Explain why connection pools need limits",
    ],
    internal:
      "The application borrows a database connection from a bounded pool and issues a parameterized query for product 42. PostgreSQL returns the matching row over that connection. The app releases the connection before returning JSON. A second sequential query adds another network round trip even when both queries execute quickly.",
    production:
      "Permit private database traffic only from authorized application instances and use a database role with the required privileges. Track pool wait time separately from query time. Across many application processes, the sum of pool limits must respect the database’s connection budget.",
    failure:
      "If the link to PostgreSQL breaks, the web process can still answer a local health request. A product lookup waits until its database deadline and returns a controlled error. A query returning zero rows during healthy operation instead means that the product was absent.",
    tradeoff:
      "Separate hosts offer independent scaling and isolation at the cost of network latency and another system to deploy. A fast indexed query called a hundred times can be slower than one batched query once every call crosses the network.",
    terms: ["Connection pool", "Round trip", "Private subnet"],
    question:
      "Each database round trip adds 4 ms of network time. What network time do five sequential lookups add on an open connection?",
    choices: ["4 ms", "1 ms", "20 ms"],
    correct: 2,
    feedback:
      "The next call waits for the previous response, so five round trips add 5 × 4 ms before query execution time.",
    challenge:
      "A page fetches a product and then each of its ten tags separately. Sketch a batched query path and identify which waits disappear.",
    summary:
      "Moving a tier changes its performance and failure behavior even if every API response keeps the same shape.",
  },
  {
    slug: "load-balancer",
    title: "Introduce a load balancer",
    overview:
      "Give the catalog one public entry point and two application instances. The load balancer chooses a healthy target for each new request.",
    why: "Sending everyone to a single app address ties the site to that machine. A stable entry point lets operators add, drain, or replace targets without changing every client.",
    objectives: [
      "Follow a request through a healthy target",
      "Explain the delay before a failed target is removed",
      "Identify what remains shared after adding two apps",
    ],
    internal:
      "In this HTTP model the balancer terminates the client connection and forwards the request upstream. Round-robin advances a cursor through eligible instances. Each target responds to health probes. Once a target fails the configured probe threshold, the balancer removes it from subsequent choices.",
    production:
      "Drain an instance during deployment so open requests get time to complete. Protect the upstream link and limit which hosts can set trusted forwarding headers. Monitor healthy target count and per-target latency. A redundant load-balancing service avoids concentrating the entire site on one entry-point machine.",
    failure:
      "An app may stop after passing its last check. A request already assigned to it can time out. Once the health state updates, fresh requests go to the remaining target. If that target has insufficient spare capacity, errors continue even after routing has recovered.",
    tradeoff:
      "Round-robin is simple for similar instances and request costs. Least-connections uses current activity as a proxy for work and can help when requests vary in duration. It requires fresh load information and can still misjudge the cost of a new request.",
    terms: ["Health probe", "Round-robin", "Connection draining"],
    question:
      "App A fails just after a successful health probe. Which request can still fail?",
    choices: [
      "A request routed to A before the next failed checks remove it.",
      "Only requests that need a new DNS answer.",
      "No requests because app B also exists.",
    ],
    correct: 0,
    feedback:
      "Health is sampled. A target can fail between observations, including after a request has already been sent.",
    challenge:
      "Two apps each sustain 90 requests/s. Can they serve 150 requests/s after one failure? Specify a spare-capacity target.",
    summary:
      "Balancing distributes incoming work. Recovery also depends on detection time, request deadlines, and surviving capacity.",
  },
  {
    slug: "horizontal-scaling",
    title: "Horizontal scaling",
    overview:
      "Add application instances to handle more catalog reads at once. The useful question is how much traffic the whole request path can sustain.",
    why: "A larger machine may eventually exceed the budget or the available hardware size. More independent workers give the team smaller increments of capacity and let traffic continue during maintenance.",
    objectives: [
      "Estimate offered load per instance",
      "Find a shared database bottleneck",
      "Reserve capacity for a failed instance",
    ],
    internal:
      "If four identical apps each sustain 100 reads/s, an even split of 280 reads/s assigns about 70 to each. Losing one raises the share to about 93. This arithmetic assumes comparable requests and a downstream database that can keep up. A growing queue means work is arriving faster than it finishes.",
    production:
      "Measure queue length, CPU, and tail latency during a representative load test. Set autoscaling limits around downstream capacity and allow for startup time. Compare the extra-instance cost with a larger single host, including the capacity held back for maintenance.",
    failure:
      "When an instance disappears, its share moves to the survivors after detection. An overloaded database can hold app connections open across the entire fleet, so adding more app connections may deepen the queue and increase timeouts.",
    tradeoff:
      "Vertical scaling is a direct response to a per-process memory limit. Horizontal scaling helps independently executable requests and accommodates rolling changes. A serialized update to one product remains a bottleneck under either strategy.",
    terms: ["Throughput", "Utilization", "Headroom"],
    question:
      "Four apps handle 100 reads/s each. Every request needs one database read and the database sustains 250 reads/s. What is the modeled sustained upper bound?",
    choices: ["400 reads/s", "250 reads/s", "650 reads/s"],
    correct: 1,
    feedback:
      "Each completed request must pass both tiers. The smaller capacity sets the upper bound, and queuing can make the latency target fail sooner.",
    challenge:
      "Plan for 280 requests/s with one app down. If each surviving app should stay at or below 80 requests/s, how many instances must be deployed?",
    summary:
      "Estimate capacity at every required tier. Check utilization again after removing an instance.",
  },
  {
    slug: "stateless-servers",
    title: "Stateless application servers",
    overview:
      "A signed-in shopper should be able to reach any catalog instance. Put the session information where every eligible instance can retrieve it.",
    why: "If app A alone remembers a shopper, routing their next request to app B can make a valid login disappear. Deployments become harder when replacing one instance also destroys its users’ sessions.",
    objectives: [
      "Locate the state needed by two successive requests",
      "Compare session affinity with shared sessions",
      "Trace how a session-store failure affects authentication",
    ],
    internal:
      "After login the service stores a session record under an unpredictable identifier. The browser sends that identifier in a secure cookie on later requests. Any app can retrieve the record, check expiry and permissions, and serve the catalog. An app can still have temporary memory while processing a request.",
    production:
      "Limit session lifetime, protect cookies with Secure and HttpOnly, and plan session revocation. Bound store lookups with deadlines. Estimate store traffic at peak authenticated request rate and keep credentials out of request logs.",
    failure:
      "Losing app A drops its in-flight work. A later request routed to B can reuse the same live session if the shared store is reachable. If authorization cannot be verified, protected operations must fail safely. Public product browsing may remain available.",
    tradeoff:
      "Session affinity reduces repeated lookups but binds a shopper to an instance and complicates failover. A shared store makes compute replaceable while introducing another network and availability dependency. Signed self-contained tokens offer a different expiry and revocation trade-off.",
    terms: ["Session affinity", "Session store", "Expiry"],
    question:
      "A signed-in shopper is moved from A to B after A stops. What lets B retain the login in the shared-session design?",
    choices: [
      "A matching private IP address.",
      "A cached DNS record.",
      "The cookie identifies a valid session both instances can retrieve.",
    ],
    correct: 2,
    feedback:
      "The next instance can reconstruct the authenticated context from the identifier and shared record.",
    challenge:
      "Write two recovery rules for a session-store outage, one for public product browsing and one for editing a price. Explain the difference.",
    summary:
      "Find every piece of information needed by a later request and give it an owner whose lifetime matches the requirement.",
  },
  {
    slug: "redis-caching",
    title: "Introduce Redis caching",
    overview:
      "Keep a reusable copy of a popular product near the application. A warm lookup can skip the database while the database retains the durable product record.",
    why: "Repeatedly fetching the same popular row consumes database capacity. A cache helps when requests reuse keys often enough to repay the memory cost and lookup overhead.",
    objectives: [
      "Trace a cache hit and a cache miss",
      "Relate hit ratio to database reads",
      "Explain how expiry and invalidation affect displayed prices",
    ],
    internal:
      "In cache-aside, the application reads product:42 from Redis. On a miss it reads PostgreSQL and stores the result with a time to live. Expiry removes an old entry’s eligibility. Under memory pressure, eviction can remove entries earlier. After a price update, invalidating the old key allows a later reader to refill it.",
    production:
      "Measure hit ratio and hit/miss latency separately for representative keys. With 1,000 catalog reads/s and a 90% hit ratio, about 100 reads/s reach the database in steady state. Plan for cold starts, concurrent misses, and expensive hot keys. Use bounded memory and keep Redis off the public network.",
    failure:
      "When Redis becomes unavailable, independent misses can turn into a surge of database reads. A short cache timeout limits the added wait. Coalescing concurrent reads for the same key and limiting fallback traffic protect the database during recovery.",
    tradeoff:
      "Long TTLs increase reuse and extend the time an old price can remain visible. Short TTLs increase database traffic. Updating the cache on writes can improve freshness, but a partial failure across the durable write and cache update still needs a recovery rule.",
    terms: ["Cache-aside", "Time to live", "Eviction"],
    question:
      "At 1,000 reads/s, a warm cache absorbs 90% of requests. If it becomes unavailable and every read falls back, how does database traffic change?",
    choices: [
      "It grows from 100 to 1,000 reads/s.",
      "It stays at 100 reads/s.",
      "It falls to 10 reads/s.",
    ],
    correct: 0,
    feedback:
      "Warm misses account for 10% of reads. Unrestricted fallback sends the entire offered load to the database.",
    challenge:
      "A seller changes a price while an earlier cache miss is still loading. Draw an ordering that could refill the old price after invalidation. What freshness guarantee can you offer?",
    summary:
      "A cache exchanges memory and freshness complexity for lower read latency and less database traffic.",
  },
  {
    slug: "database-replication",
    title: "Database replication",
    overview:
      "Copy the catalog changes from a primary database to a replica. The two machines can temporarily show different prices for the same product.",
    why: "A single database concentrates both read traffic and recovery risk. A replica can serve selected readers and provide a candidate for failover if the primary becomes unavailable.",
    objectives: [
      "Distinguish commit acknowledgement from replay",
      "Demonstrate a stale read after a price update",
      "Identify the risk in promoting a lagging replica",
    ],
    internal:
      "The primary commits a price change and ships a log record to its follower. In asynchronous replication the primary can acknowledge the seller before the follower applies that record. The follower serves its locally applied version. To support read-your-writes, route the seller back to the primary or wait for a replica to reach the acknowledged position.",
    production:
      "Measure replication position and time lag, monitor disk space for retained logs, and rehearse failover. Prevent the old primary from accepting writes after promotion. Keep independent backups because an accidental delete can propagate to every replica.",
    failure:
      "If the primary fails after acknowledging a write but before that write reaches the replica, promotion can expose the older price. Waiting for an additional durable copy before acknowledging a write trades extra latency and possible write unavailability for stronger durability.",
    tradeoff:
      "Asynchronous copies keep foreground writes independent of a slow replica. Synchronous acknowledgement couples writes to the selected replica and its network path. State which events count as acknowledged, durable, and visible in each design.",
    terms: ["Replication lag", "Read-your-writes", "Promotion"],
    question:
      "The seller sees a successful update and immediately reads the old price from a healthy follower. Which event may still be pending?",
    choices: [
      "The browser’s DNS lookup.",
      "The follower applying the committed change.",
      "A new product ID assignment.",
    ],
    correct: 1,
    feedback:
      "An asynchronous follower can be reachable and still be behind the primary’s committed position.",
    challenge:
      "Public catalog reads can lag by seconds, but a seller must see their edit immediately. Specify a read-routing policy for each user.",
    summary:
      "Follow a write through acknowledgement, transfer, and replay. Those are distinct events with different consequences during failure.",
  },
  {
    slug: "database-partitioning",
    title: "Database partitioning",
    overview:
      "Assign different product keys to different database shards. Routing decides which shard owns a row, while replication decides how many copies of that row exist.",
    why: "A complete catalog can exceed the storage or write throughput available on one database. Dividing ownership lets different machines process independent keys in parallel.",
    objectives: [
      "Distinguish sharding from replication",
      "Find an owner for a key on a hash ring",
      "Explain why one popular product can still overload a shard",
    ],
    internal:
      "Range sharding keeps neighboring keys together for ordered scans. Modulo hashing assigns the remainder of the key hash divided by shard count. A count change can move keys between existing owners. On this lesson’s consistent hash ring, select the first clockwise token at or after the key hash and wrap at the end. Adding a shard leaves existing tokens in place and moves only the intervals claimed by its new tokens.",
    production:
      "Record per-shard request rate, storage, and hot keys. A balanced number of keys can hide a very uneven request rate. Real repartitioning copies data, catches up intervening writes, and changes routing metadata. Protect the handoff so reads and writes agree on the current owner.",
    failure:
      "With one owner and no replica for each shard, losing a shard removes access to its keys. Queries on healthy shards can still succeed. A scatter-gather search across the entire catalog must choose how to represent incomplete results.",
    tradeoff:
      "Key ranges support ordered queries but a hot range can attract most writes. Hashing can distribute distinct keys more evenly while making range queries contact many owners. A single extremely popular key still needs an explicit strategy such as caching reads.",
    terms: ["Shard key", "Virtual node", "Hot spot"],
    question:
      "One product receives half of all reads. What happens when its shard gains more virtual nodes while that key still has one owner?",
    choices: [
      "Every reader gets a private shard.",
      "The key is duplicated across every virtual node.",
      "Reads for that key still converge on one owner.",
    ],
    correct: 2,
    feedback:
      "Virtual nodes distribute key ranges more flexibly. A lookup for the same key resolves to the same owner until ownership changes.",
    challenge:
      "Choose a shard key for exact product lookup and explain how your choice affects a merchant’s report across all their products.",
    summary:
      "Choose a shard key from the operations you must serve. Test routing, skew, migration, and loss of one owner.",
  },
  {
    slug: "component-failures",
    title: "Handle component failures",
    overview:
      "A request can fail even when most of the catalog is healthy. Trace the boundary where a timeout occurs and decide what each caller can safely do next.",
    why: "An unbounded wait occupies a connection and often a worker. During an outage, many small waits can exhaust healthy upstream services and turn a partial failure into a larger one.",
    objectives: [
      "Distinguish a timeout from proof that a write failed",
      "Budget time across retries",
      "Choose a fallback that preserves correctness",
    ],
    internal:
      "Give the request an overall deadline. Each dependency gets part of the remaining budget. A retry consumes the same budget and should be bounded. Backoff spaces attempts apart, and jitter reduces synchronized retries. For a write with an uncertain outcome, a durable operation identifier can let the receiver recognize repeated attempts.",
    production:
      "Log the operation, dependency, and elapsed time with a correlation identifier. Propagate useful error context while keeping credentials and customer data out of logs. Track fallback volume and duplicate suppression. Exercise failure paths under load so recovery does not overwhelm the remaining capacity.",
    failure:
      "An unavailable app can be bypassed once health probes detect it. A cache timeout may fall back to the database within a traffic budget. If the authoritative database is unavailable, an unverified price update must return an error or an explicitly pending state under a durable queue contract.",
    tradeoff:
      "Failing fast frees resources and surfaces an error early. Retrying can hide brief interruptions when the operation is safe to repeat. Serving a cached product description can preserve browsing during a database outage, but charging a customer requires a policy for authoritative prices.",
    terms: ["Deadline", "Idempotency", "Backoff"],
    question:
      "A price-update request times out after the database may have committed it. What can the client conclude?",
    choices: [
      "The outcome is unknown until it reconciles the operation.",
      "The database rolled back automatically.",
      "An immediate unrestricted retry always preserves all effects.",
    ],
    correct: 0,
    feedback:
      "A delayed or lost acknowledgement can hide a successful commit. Reconciliation or a deduplicated operation makes recovery safer.",
    challenge:
      "Give a 200 ms read two bounded attempts, time for backoff, and time to return an error. Explain what happens when the first attempt uses its full budget.",
    summary:
      "Specify failure behavior for each operation. The right response depends on the deadline, authoritative data, and whether repetition is safe.",
  },
  {
    slug: "millions-of-users",
    title: "Scale to millions of users",
    overview:
      "Translate the size of the audience into work the catalog must perform. Use those estimates to design a system that keeps serving product reads during an app failure.",
    why: "Two shops with one million accounts can have different traffic by orders of magnitude. Capacity planning needs active users, requests per visit, peak concentration, object sizes, and freshness requirements.",
    objectives: [
      "Convert daily activity into peak request rates",
      "Size application and data paths separately",
      "Defend an architecture under a stated failure",
    ],
    internal:
      "Suppose one million daily shoppers make 20 product reads each. Dividing 20 million reads by 86,400 seconds gives about 231 reads/s on average. An assumed fivefold peak gives about 1,157 reads/s. With a measured 90% cache hit ratio at peak, roughly 116 reads/s reach storage before writes and background work. Image bandwidth is a separate calculation using image size and retrieval rate.",
    production:
      "Serve versioned product images from object storage through a CDN. Keep public traffic at the edge, distribute replaceable app instances across failure zones, and restrict database access to private networks. Compare peak and degraded capacity, tail latency, cache behavior, consistency, recovery targets, and the cost of idle headroom.",
    failure:
      "Recalculate capacity after losing one app. Then calculate database load after a cold cache or cache outage. Zone failure can remove several supposedly independent instances together. Document which operations continue and how stale their results can become.",
    tradeoff:
      "A larger single-region deployment is easier to operate for a local audience. Multi-region reads can lower distant-user latency but add data movement and more complicated recovery and freshness policies. Start with measured requirements and revisit the design when the distribution of traffic changes.",
    terms: ["Peak QPS", "Availability zone", "Tail latency"],
    question:
      "Which input lets you turn a registered-account count into a first estimate of peak read throughput?",
    choices: [
      "The number of tables alone.",
      "Active users, reads per active user, a time window, and a peak multiplier.",
      "The number of availability zones alone.",
    ],
    correct: 1,
    feedback:
      "Audience becomes load only after you specify how often it acts. Validate the peak assumption against real request traces when they become available.",
    challenge:
      "Design a catalog that survives one app failure at peak read traffic. Trace a public read and a seller update, identify the authoritative price, and explain your degraded behavior when Redis is unavailable.",
    summary:
      "A defensible design connects a workload, a correctness requirement, and a failure budget to each component it introduces.",
  },
];
