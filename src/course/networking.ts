import { lesson, dial, code } from "./unit.ts";
export const networking = [
  lesson({
    slug: "dns-ttl",
    title: "DNS resolution and cache lifetime",
    overview:
      "A shopper types catalog.example. Before opening a socket, the browser needs an address. A recursive resolver can answer from a cached record or follow referrals to the zone that owns the name.",
    why: "A stable service name lets operators move compute between addresses. Caching reduces trips to authoritative servers while delaying when clients observe a change.",
    goals: [
      "Trace a cold lookup through the DNS hierarchy",
      "Predict when a cached address can change",
    ],
    terms: ["Recursive resolver", "Authoritative server", "TTL"],
    internal:
      "The resolver caches a record with an expiry. A root referral points it toward the top-level domain, which delegates the catalog zone. The authoritative answer supplies the address and TTL. Each cache serves the remaining lifetime. Updating the zone cannot recall a record already cached elsewhere.",
    production:
      "Before a planned migration, reduce TTL early enough for the previous TTL to expire. Keep the old endpoint serving during the overlap. Measure resolver errors separately from HTTP failures.",
    failure:
      "An authoritative outage can be invisible to clients with fresh answers. A cold resolver can time out even while the web server is healthy. Serving stale data during an outage is a resolver policy.",
    tradeoff:
      "Short TTLs speed up address changes and increase authoritative query load. Long TTLs are attractive for stable endpoints.",
    mechanism: {
      actors: ["Browser", "Resolver", "Root", "TLD", "Zone"],
      normal: [
        [
          0,
          1,
          "DNS",
          "Ask for the catalog address. The resolver has no cached answer.",
        ],
        [1, 2, "DNS", "Find the servers responsible for the top-level domain."],
        [2, 1, "Referral", "Return TLD nameservers."],
        [1, 3, "DNS", "Ask where the catalog zone is hosted."],
        [3, 1, "Referral", "Return the zone delegation."],
        [1, 4, "DNS", "Query the authoritative server."],
        [4, 1, "A record", "Return the IPv4 address with its TTL."],
        [1, 0, "DNS", "Cache the record and reply to the browser."],
      ],
      variation: "Fresh cached answer",
      changed: [
        [0, 1, "DNS", "Request the same name before expiry."],
        [
          1,
          1,
          "Check TTL",
          "Compare the current time with the cached record expiry.",
        ],
        [
          1,
          0,
          "Cache hit",
          "Return the cached address with remaining TTL. No authoritative query occurs.",
        ],
      ],
    },
    experiment: dial(
      "Record TTL",
      "s",
      1,
      120,
      30,
      "Authoritative queries",
      "queries/min",
      (x) => 60 / x,
      "One continuously busy resolver refreshes one record immediately at expiry. The long-run rate is 60 / TTL.",
      20,
      "at most",
      3,
      "Estimate the longest time an old address could still be returned after cutover.",
    ),
    quiz: [
      "Which cache observes a changed address immediately?",
      [
        "Every resolver once the zone is edited",
        "A resolver making a fresh authoritative lookup",
        "Every browser after TCP reconnects",
      ],
      1,
      "A fresh lookup can see the update. Existing unexpired answers keep their own expiry.",
    ],
    challenge:
      "Choose a TTL for a planned cutover. Explain how you will protect clients still using the old address.",
    takeaway: "Address discovery and endpoint health have different lifetimes.",
    supplement: [
      "DNS concepts · RFC 1034, §§4–5",
      "https://www.rfc-editor.org/rfc/rfc1034",
    ],
    exercise: code(
      "Honor the remaining TTL",
      "Return the cached address if now is strictly before expiry, otherwise return None.",
      "resolve(address, expires, now)",
      "return address if now < expires else None",
      [
        ['resolve("A", 30, 29)', '"A"'],
        ['resolve("A", 30, 30)', "None"],
      ],
      "Expiry is an absolute instant.",
    ),
  }),
  lesson({
    slug: "tcp-tls",
    title: "TCP, TLS, and connection reuse",
    overview:
      "Fetching a tiny price can take several network round trips before the first response byte arrives. Separate establishing a TCP stream, authenticating the endpoint with TLS, and exchanging HTTP data.",
    why: "A byte stream must handle loss and ordering. An encrypted channel must also establish keys and authenticate the intended service.",
    goals: [
      "Account for network round trips on a cold connection",
      "Identify the trust boundary at a terminating proxy",
    ],
    terms: ["RTT", "TLS handshake", "Keep-alive"],
    internal:
      "TCP exchanges SYN, SYN-ACK, and ACK to establish connection state. In an ordinary full TLS 1.3 handshake the client offers a key share and the server authenticates its handshake. The client checks the certificate and service name before sending the HTTP request. A reused connection skips both setup phases.",
    production:
      "Keep a bounded pool of warm connections. Check keep-alive and idle timeouts at both ends. If a proxy terminates TLS, configure the next hop according to the trust requirements of that network.",
    failure:
      "A reachable IP can present a certificate for a different name. Authentication then fails before application data is sent. Reusing a socket silently closed by the peer may require reconnecting.",
    tradeoff:
      "Warm connections save setup latency but consume descriptors and memory. Large idle pools can waste capacity during quiet periods.",
    mechanism: {
      actors: ["Browser", "TLS edge", "Catalog"],
      normal: [
        [0, 1, "TCP SYN", "Open a new byte stream."],
        [1, 0, "SYN-ACK", "Acknowledge the proposed connection."],
        [0, 1, "ACK + TLS", "Complete TCP setup and send ClientHello."],
        [
          1,
          0,
          "TLS",
          "Return authenticated handshake messages and certificate.",
        ],
        [0, 1, "HTTPS", "Validate the endpoint, finish TLS and send GET."],
        [
          1,
          2,
          "HTTP",
          "Forward the catalog lookup over an established upstream connection.",
        ],
        [2, 1, "HTTP", "Return the product."],
        [1, 0, "HTTPS", "Deliver the encrypted response."],
      ],
      variation: "Reused TLS connection",
      changed: [
        [
          0,
          1,
          "HTTPS",
          "Send the request on an existing authenticated stream.",
        ],
        [1, 2, "HTTP", "Forward the lookup."],
        [2, 1, "HTTP", "Return product data."],
        [1, 0, "HTTPS", "Return the first response bytes."],
      ],
    },
    experiment: dial(
      "Network RTT",
      "ms",
      5,
      100,
      30,
      "Cold first byte",
      "ms",
      (x) => 3 * x + 8,
      "One RTT for TCP, one for full TLS 1.3, one for HTTP and 8 ms of server work. DNS, loss and resumption are excluded.",
      40,
      "at most",
      98,
      "Explain when moving the edge closer helps and which setup costs connection reuse removes.",
    ),
    quiz: [
      "A second GET reuses a live TLS connection. What still consumes time?",
      [
        "A full certificate handshake",
        "A fresh TCP handshake",
        "The HTTP exchange and backend processing",
      ],
      2,
      "The established channel removes setup. Data still travels to the server and back.",
    ],
    challenge:
      "Choose an edge location under the latency budget. Compare moving the edge with reusing an existing connection.",
    takeaway:
      "For small responses, round trips often dominate the transfer itself.",
    supplement: [
      "TLS 1.3 handshake · RFC 8446, §2",
      "https://www.rfc-editor.org/rfc/rfc8446",
    ],
    exercise: code(
      "Budget time to first byte",
      "Return milliseconds for either a warm request (one RTT) or a cold request (three RTTs), plus processing time.",
      "first_byte(rtt, work, warm)",
      "return (1 if warm else 3) * rtt + work",
      [
        ["first_byte(20, 8, True)", "28"],
        ["first_byte(20, 8, False)", "68"],
      ],
      "Count setup separately from the request.",
    ),
  }),
  lesson({
    slug: "http-conditions",
    title: "HTTP resources and conditional requests",
    overview:
      "A catalog response names a representation with an entity tag. A returning client can ask whether its saved copy is still current before transferring it again.",
    why: "Repeated transfers of an unchanged catalog consume bandwidth. Conditional reads let the server validate a cached copy; conditional writes can prevent a stale client from overwriting a newer edit.",
    goals: [
      "Interpret 200, 304 and 412 responses",
      "Separate validation from freshness",
    ],
    terms: ["ETag", "If-None-Match", "If-Match"],
    internal:
      "A GET with If-None-Match supplies the tag of a stored representation. A match can return 304 without the representation body. A stale tag receives the new representation. A seller updating a price can instead require If-Match with a strong tag. A failed precondition returns 412.",
    production:
      "Scope cached entries to the selected representation and authorization context. Put the tag comparison and the write in the same atomic operation for conditional updates.",
    failure:
      "Serving a personalized price from a shared cache under a public key leaks the wrong representation. A stale seller edit should fail explicitly so the seller can review the latest price.",
    tradeoff:
      "Validation saves bytes at the cost of a network round trip. A freshness window can eliminate that round trip while accepting a bounded stale interval.",
    mechanism: {
      actors: ["Browser", "HTTP edge", "Catalog"],
      normal: [
        [0, 1, "GET", "Send If-None-Match with tag v7."],
        [1, 2, "Validate", "Look up the current representation tag."],
        [2, 1, "Metadata", "The current tag is still v7."],
        [1, 0, "304", "Send validation headers. Reuse the stored body."],
      ],
      variation: "Representation changed",
      changed: [
        [0, 1, "GET", "Send the saved tag v7."],
        [1, 2, "Validate", "Look up the product representation."],
        [2, 1, "New version", "The current representation has tag v8."],
        [1, 0, "200", "Return v8 and its full body. Replace the saved copy."],
      ],
    },
    experiment: dial(
      "Unchanged responses",
      "%",
      0,
      100,
      70,
      "Body transfer",
      "KiB/s",
      (x) => 10 * 20 * (1 - x / 100),
      "Ten validations per second. Each changed response carries a 20 KiB body. Ignore headers and compression.",
      65,
      "at most",
      60,
      "Identify the traffic mix this bandwidth budget assumes. Explain what still happens on a 304.",
    ),
    quiz: [
      "When may the browser reuse its stored body after validation?",
      [
        "After 304 for its selected representation",
        "After any 412",
        "After any network timeout",
      ],
      0,
      "A 304 confirms the validator for the stored representation. A 412 describes a failed precondition.",
    ],
    challenge:
      "Size a catalog link and explain when validation alone will miss the bandwidth target.",
    takeaway:
      "Validators let an origin communicate version identity without retransmitting an unchanged body.",
    supplement: [
      "HTTP preconditions · RFC 9110, §13",
      "https://www.rfc-editor.org/rfc/rfc9110",
    ],
    exercise: code(
      "Choose the conditional GET status",
      "For an existing resource with one strong tag, return 304 for a matching supplied tag and 200 otherwise. None means no validator.",
      "get_status(current, supplied)",
      "return 304 if supplied is not None and current == supplied else 200",
      [
        ['get_status("v1", "v1")', "304"],
        ['get_status("v2", "v1")', "200"],
        ['get_status("v1", None)', "200"],
      ],
      "Compare the selected representation tags.",
    ),
  }),
  lesson({
    slug: "proxy-deadline",
    title: "Reverse proxies and request deadlines",
    overview:
      "A reverse proxy accepts a client request and makes a second request upstream. Both requests spend the same customer-visible time budget.",
    why: "Independent per-hop timeouts can let abandoned work pile up. An end-to-end deadline bounds the time available to the whole operation.",
    goals: ["Propagate a remaining budget", "Decide when a retry can finish"],
    terms: ["Reverse proxy", "Deadline", "Cancellation"],
    internal:
      "At each hop, measure elapsed time and reserve enough time to send the final response. Pass the remaining budget downstream. A timeout only describes what the caller observed. The upstream may have committed a write before its response was lost.",
    production:
      "Track upstream queue and service times separately. Forward cancellation where supported and make retried mutations idempotent. Reserve retries for transient failures with enough budget.",
    failure:
      "An overloaded catalog times out after the proxy has already retried. Both copies can still be doing work unless cancellation is honored.",
    tradeoff:
      "A short timeout limits occupancy but can discard useful slow responses. A long timeout improves tolerance of temporary slowness and increases resource retention.",
    mechanism: {
      actors: ["Client", "Proxy", "Backend"],
      normal: [
        [0, 1, "HTTP", "Start a 200 ms request."],
        [1, 1, "Timer", "Spend 30 ms in queue and reserve 20 ms for return."],
        [1, 2, "RPC", "Send a 150 ms remaining budget."],
        [2, 1, "Response", "Return after 80 ms of work."],
        [1, 0, "HTTP", "Deliver before the original deadline."],
      ],
      variation: "Deadline consumed",
      changed: [
        [0, 1, "HTTP", "Start the same 200 ms request."],
        [1, 1, "Timer", "Queue for 185 ms. Return reserve is 20 ms."],
        [
          1,
          0,
          "504",
          "No downstream budget remains. Fail before starting more work.",
        ],
      ],
    },
    experiment: dial(
      "Queue time",
      "ms",
      0,
      200,
      40,
      "Remaining upstream budget",
      "ms",
      (x) => Math.max(0, 200 - x - 20),
      "The client deadline is 200 ms. Reserve 20 ms for the final response. A negative remainder becomes zero.",
      65,
      "at least",
      100,
      "Explain how you would enforce the queue limit and what happens to rejected requests.",
    ),
    quiz: [
      "A write times out at the proxy. What can the client conclude?",
      [
        "The database rolled back",
        "The write outcome is unknown",
        "It is always safe to retry",
      ],
      1,
      "A response may be lost after a successful commit. Recover the outcome or deduplicate retries.",
    ],
    challenge:
      "Choose a queue admission threshold that preserves downstream processing time.",
    takeaway: "Each hop spends part of the same deadline.",
    exercise: code(
      "Compute remaining budget",
      "Return a nonnegative upstream time budget after elapsed time and return reserve.",
      "remaining(deadline, elapsed, reserve)",
      "return max(0, deadline - elapsed - reserve)",
      [
        ["remaining(200, 40, 20)", "140"],
        ["remaining(200, 195, 20)", "0"],
      ],
      "Clamp the remainder before forwarding.",
    ),
  }),
  lesson({
    slug: "connection-pools",
    title: "Connection pools and admission control",
    overview:
      "A database connection pool lends a small set of sessions to many requests. Requests arriving while every connection is leased must wait or be rejected.",
    why: "Opening a session for every read wastes setup work. Unlimited simultaneous queries can exhaust database memory and make all requests slower.",
    goals: [
      "Distinguish waiting from executing",
      "Estimate the throughput ceiling of a bounded pool",
    ],
    terms: ["Lease", "Pool wait", "Concurrency"],
    internal:
      "Checkout grants exclusive use of a connection in this model. A handler runs its query, finishes or rolls back its transaction, clears request-specific state and returns the session. A waiter can then proceed. A leaked lease shrinks effective capacity.",
    production:
      "Set an acquisition timeout and bound the waiting queue. Budget connection counts across all app instances, including temporary extra instances during a rollout.",
    failure:
      "A slow query holds a lease longer. Even with an unchanged arrival rate, other requests wait longer and may time out before executing SQL.",
    tradeoff:
      "More connections can increase concurrency until the database saturates. Past that point, contention may reduce throughput.",
    mechanism: {
      actors: ["Handler", "Pool", "Database"],
      normal: [
        [0, 1, "Checkout", "Request one free connection."],
        [1, 0, "Lease", "Grant an idle session."],
        [0, 2, "SQL", "Execute one product read."],
        [2, 0, "Rows", "Return the result and finish the transaction."],
        [0, 1, "Release", "Return the reset session to the idle list."],
      ],
      variation: "Pool exhausted",
      changed: [
        [0, 1, "Checkout", "All sessions are leased."],
        [1, 1, "Wait", "Keep the handler in a bounded acquisition queue."],
        [
          1,
          0,
          "Timeout",
          "Deadline expires before a lease becomes free. No SQL was sent.",
        ],
      ],
    },
    experiment: dial(
      "Pool size",
      "connections",
      1,
      32,
      8,
      "Ideal service ceiling",
      "reads/s",
      (x) => x * 25,
      "Every lease lasts 40 ms and processes one read. The database has no additional bottleneck. Capacity = connections / 0.040.",
      6,
      "at least",
      225,
      "Explain how a real database bottleneck could invalidate this upper bound.",
    ),
    quiz: [
      "Pool wait rises while query duration stays flat. Which metric identifies a leak?",
      ["DNS TTL", "Response body size", "Leases that never return"],
      2,
      "Long-lived checked-out sessions reduce availability to waiters even if completed queries remain fast.",
    ],
    challenge:
      "Size one pool and defend the total database connection count during deployment.",
    takeaway: "Bound both active sessions and waiting work.",
    exercise: code(
      "Budget database slots",
      "Reserve admin slots, then return the maximum equal integer pool size per live app. Assume apps > 0.",
      "pool_budget(total, reserved, apps)",
      "return max(0, total - reserved) // apps",
      [
        ["pool_budget(100, 10, 6)", "15"],
        ["pool_budget(8, 9, 3)", "0"],
      ],
      "Round down to keep the fleet inside its limit.",
    ),
  }),
  lesson({
    slug: "token-bucket",
    title: "Rate limiting with a token bucket",
    overview:
      "A token bucket earns permission to accept requests over time. Its refill rate sets sustained throughput and its capacity bounds a short burst.",
    why: "A fixed per-second counter can admit two bursts across a window boundary. A bucket makes the burst allowance explicit and protects backend capacity.",
    goals: [
      "Compute a refill after idle time",
      "Distinguish burst capacity from sustained rate",
    ],
    terms: ["Token bucket", "Burst capacity", "Admission"],
    internal:
      "At arrival, add elapsed time multiplied by the refill rate and clamp the balance to capacity. An admitted unit-cost request consumes one token. If the balance is below one, reject or defer. Refill and deduction must be atomic for concurrent requests sharing a key.",
    production:
      "Scope limits by tenant and operation. A local bucket on each replica multiplies the aggregate allowance unless the quota is partitioned. A centralized limiter adds latency and its own failure policy.",
    failure:
      "Five gateways independently using one tenant’s entire allowance can admit five times the intended steady rate. Losing limiter state can also create a fresh burst.",
    tradeoff:
      "Large buckets absorb legitimate bursts and release more load at once. Small buckets protect the backend while increasing rejections.",
    mechanism: {
      actors: ["Caller", "Gateway", "Bucket", "Backend"],
      normal: [
        [0, 1, "HTTP", "Send a product query."],
        [
          1,
          2,
          "Atomic update",
          "Refill from elapsed time and inspect balance.",
        ],
        [2, 1, "Admit", "Deduct one token."],
        [1, 3, "HTTP", "Forward admitted request."],
        [3, 1, "HTTP", "Return product data to the gateway."],
        [1, 0, "HTTP", "Deliver the admitted response."],
      ],
      variation: "Bucket empty",
      changed: [
        [0, 1, "HTTP", "Send another request immediately."],
        [1, 2, "Atomic update", "No refill time has elapsed. Balance is zero."],
        [2, 1, "Deny", "Leave the balance unchanged."],
        [1, 0, "429", "Reject before consuming backend capacity."],
      ],
    },
    experiment: dial(
      "Bucket capacity",
      "tokens",
      1,
      60,
      12,
      "Immediate admissions",
      "requests",
      (x) => Math.min(40, x),
      "A full bucket receives 40 simultaneous unit-cost requests; no time passes between them.",
      18,
      "at most",
      15,
      "Explain the cost to legitimate bursts and why changing the sustained refill rate alone cannot prevent the initial burst.",
    ),
    quiz: [
      "What caps a burst after a long idle period?",
      [
        "Bucket capacity",
        "Time since server boot",
        "Number of database replicas",
      ],
      0,
      "Refill stops at capacity. Long idle periods cannot accumulate unlimited tokens.",
    ],
    challenge:
      "Limit an instantaneous tenant burst while explaining the separate sustained-rate policy.",
    takeaway: "Capacity and refill rate control different load patterns.",
    exercise: code(
      "Refill and admit",
      "Return (remaining_tokens, admitted) after refill and one unit-cost request. Inputs are nonnegative integers.",
      "admit(tokens, elapsed, rate, cap)",
      "balance = min(cap, tokens + elapsed * rate)\nreturn (balance - 1, True) if balance >= 1 else (balance, False)",
      [
        ["admit(0, 0, 2, 5)", "(0, False)"],
        ["admit(1, 9, 2, 5)", "(4, True)"],
      ],
      "Clamp before deducting the request cost.",
    ),
  }),
];
