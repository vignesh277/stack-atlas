import { code, dial, lesson, type Unit } from "./unit.ts";

export const enrichedCases: Unit[] = [
  lesson({
    slug: "case-rate-limiter",
    title: "Case study · A distributed rate limiter",
    overview:
      "A tenant buys a bucket with 100 tokens and a refill of ten tokens per second. Every gateway serving that tenant must charge the same budget. A full bucket permits a short burst.",
    why: "If three gateways each grant the full budget, routing a request to a different gateway effectively creates tokens.",
    goals: [
      "Trace an atomic token charge",
      "Bound the effect of losing the counter store",
    ],
    terms: ["Token bucket", "Burst capacity", "Fail closed"],
    internal:
      "Store the token balance and last refill time together. At the authority, add elapsed time times the refill rate, cap at capacity, then consume one token if available. Serialize refill and debit for each tenant. With a fixed budget per interval, a central allocator can also issue disjoint local grants. A gateway must stop spending an exhausted grant.",
    production:
      "Hash tenant IDs to limiter shards. Track rejected traffic by reason, including store unavailability, so a quota increase does not hide an unhealthy shard. Identify tenants from authenticated credentials.",
    failure:
      "A counter timeout leaves the client uncertain whether a debit occurred. For expensive operations a gateway can fail closed. Distinguish dependency failure from a known quota rejection in its response.",
    tradeoff:
      "Charging each call centrally shares unused capacity across gateways at the cost of a network trip. Local grants reduce that cost but can strand tokens at quiet gateways.",
    mechanism: {
      actors: ["Caller", "Gateway", "Quota shard", "Service"],
      normal: [
        [0, 1, "HTTPS", "Submit a tenant-scoped request."],
        [1, 2, "Atomic debit", "Refill to capacity and charge one token."],
        [2, 1, "Granted", "Return the new balance."],
        [1, 3, "RPC", "Forward the admitted request."],
      ],
      variation: "Burst empties the bucket",
      changed: [
        [0, 1, "HTTPS", "A second caller arrives before the next refill."],
        [1, 2, "Atomic debit", "The balance is below one."],
        [2, 1, "Denied", "Compute when the next token becomes available."],
        [1, 0, "429", "Return a retry delay without contacting the service."],
      ],
    },
    experiment: dial(
      "Refill rate",
      "tokens/s",
      1,
      20,
      5,
      "Admissions in ten seconds",
      "requests",
      (r) => 100 + 10 * r,
      "Start full with 100 tokens, a continuous backlog and immediate consumption. Count the initial burst and ten seconds of refill. One request costs one token.",
      8,
      "at least",
      240,
      "Explain what changes when the tenant is idle for half the interval.",
    ),
    quiz: [
      "Why perform refill and debit atomically?",
      [
        "To guarantee a response from the service",
        "To keep concurrent gateways from spending the same token",
        "To align every tenant to the same second",
      ],
      1,
      "Reading and writing a balance separately lets two gateways observe one token and both admit their callers.",
    ],
    challenge:
      "Choose a policy for a quota-store outage on a paid export endpoint. Specify the response, client retry behavior and maximum extra work your policy admits.",
    takeaway:
      "A distributed limit depends on which authority may mint tokens and which operations serialize spending.",
    exercise: code(
      "Replay a token bucket",
      "Given nondecreasing integer arrival times, return a Boolean per request. Start full at time zero. Each accepted request costs one token.",
      "admit(times, capacity, rate)",
      "tokens = capacity\nlast = 0\nresults = []\nfor now in times:\n    tokens = min(capacity, tokens + (now-last)*rate)\n    allowed = tokens >= 1\n    results.append(allowed)\n    tokens -= int(allowed)\n    last = now\nreturn results",
      [
        ["admit([0,0,0,1],2,1)", "[True,True,False,True]"],
        ["admit([10,10,10],1,2)", "[True,False,False]"],
        ["admit([],1,1)", "[]"],
      ],
      "Idle time can refill the bucket only up to capacity.",
    ),
  }),
  lesson({
    slug: "case-distributed-cache",
    title: "Case study · A distributed cache",
    overview:
      "A catalog API routes each product key to a cache owner. The owner can forget an entry at any time. A durable catalog database remains the source for a miss.",
    why: "Adding memory to a pool helps only if clients agree on where a key lives. Moving too many hot keys at once can flood the database.",
    goals: [
      "Separate ownership from eviction",
      "Explain the cost of losing one cache shard",
    ],
    terms: ["Virtual node", "LRU", "Request coalescing"],
    internal:
      "Place virtual nodes on a hash ring and route a key to the next clockwise token. Within an owner, an LRU list orders entries by last access. On a miss, allow one in-flight fetch per key, then share its result with waiters. The ring changes ownership while LRU chooses which local data to retain.",
    production:
      "Version the ring, warm new owners gradually, and cap concurrent origin reads. Observe hit ratios per shard and per key because one popular product can dominate traffic even under even key counts.",
    failure:
      "When an owner disappears, its successor starts cold. Coalescing helps repeated requests for one key, while many distinct misses still require an origin admission limit.",
    tradeoff:
      "More virtual nodes smooth ownership of many similarly popular keys. Replicating an individual hot key distributes its reads but increases memory use and invalidation work.",
    mechanism: {
      actors: ["Catalog API", "Router", "Cache owner", "Catalog DB"],
      normal: [
        [0, 1, "GET key", "Look up item 23."],
        [1, 2, "Ring lookup", "The next token belongs to C."],
        [2, 3, "SQL read", "C coalesces concurrent misses for item 23."],
        [3, 2, "Row", "Cache the value with an expiry."],
        [2, 0, "Value", "Complete all waiting requests."],
      ],
      variation: "Owner removed from the ring",
      changed: [
        [0, 1, "GET key", "A new read sees ring version 8."],
        [1, 2, "Remap", "Route to the surviving successor with a cold cache."],
        [2, 3, "Bounded fetch", "Reserve origin capacity before refilling."],
        [3, 2, "Row", "Store item 23 under its new owner."],
      ],
    },
    experiment: dial(
      "Equal-size cache shards",
      "shards",
      2,
      20,
      5,
      "Expected newly cold keys",
      "keys",
      (n) => Math.round(60000 / n),
      "60,000 warmed keys, equal expected ownership, no replicas. One shard disappears. The estimate ignores unequal popularity and placement variance.",
      6,
      "at most",
      5000,
      "Explain why the number of newly cold keys does not determine database requests per second.",
    ),
    quiz: [
      "A single product causes 60% of reads. Which change can spread its cache traffic?",
      [
        "Add more ring tokens per server",
        "Increase every TTL by one second",
        "Read from several replicas of the product",
      ],
      2,
      "All copies of one key still hash to one owner unless the routing policy permits more than one replica.",
    ],
    challenge:
      "Plan a rolling owner replacement with a database budget of 300 extra reads per second. Explain what you would measure before moving the next group of keys.",
    takeaway:
      "Ownership, retention and origin protection solve distinct problems on the read path.",
    exercise: code(
      "Evict the least recently used key",
      "Process keys in order, refreshing recency on every access. Return remaining keys from oldest to newest. Capacity can be zero.",
      "lru(keys, capacity)",
      "order = []\nfor key in keys:\n    if key in order:\n        order.remove(key)\n    order.append(key)\n    if len(order) > capacity:\n        order.pop(0)\nreturn order",
      [
        ["lru(['a','b','a','c'],2)", "['a','c']"],
        ["lru(['x'],0)", "[]"],
        ["lru(['k','k'],3)", "['k']"],
      ],
      "A hit moves its key to the most recently used position.",
    ),
  }),
  lesson({
    slug: "case-unique-id",
    title: "Case study · Generating unique IDs",
    overview:
      "A worker composes an ID from elapsed milliseconds, its worker number, and a sequence within that millisecond. Once worker identities are unique, healthy workers can issue IDs independently.",
    why: "Many services need IDs before a database write. A global counter on the request path introduces shared latency and an availability dependency.",
    goals: [
      "Translate a bit allocation into per-worker capacity",
      "Handle rollback and worker identity reuse",
    ],
    terms: ["Epoch", "Worker lease", "Sequence overflow"],
    internal:
      "Reserve fields of fixed width and check bounds before packing. Increment the sequence while the timestamp stays equal. Once all values are used, wait for the next tick. Persist a safe timestamp watermark or delay reuse of a worker number until every previous timestamp for that number is behind the clock.",
    production:
      "Fence old issuers before reassigning worker numbers. Check the timestamp horizon against service lifetime. Numeric order is approximate across machines because their clocks can differ.",
    failure:
      "If the clock moves backwards, issuing at the observed time risks reusing a tuple. Reject or wait until the previous safe time has passed. A restarted process needs the same protection as a running one.",
    tradeoff:
      "A random identifier avoids worker-number allocation and reveals less timing information. Time-prefixed IDs are compact and sortable but expose creation time and need clock discipline.",
    mechanism: {
      actors: ["Caller", "ID worker", "Clock", "Registry"],
      normal: [
        [1, 3, "Acquire identity", "Start with exclusive worker number 17."],
        [0, 1, "Allocate", "Request an ID."],
        [1, 2, "Read tick", "Observe a millisecond above the watermark."],
        [1, 0, "ID", "Pack timestamp, worker 17 and sequence zero."],
      ],
      variation: "Clock regresses",
      changed: [
        [0, 1, "Allocate", "The worker remembers timestamp 801."],
        [1, 2, "Read tick", "The clock now returns 799."],
        [
          1,
          0,
          "Unavailable",
          "Refuse to emit an ID before the safe watermark.",
        ],
      ],
    },
    experiment: dial(
      "Sequence width",
      "bits",
      1,
      14,
      6,
      "Per-worker ceiling",
      "IDs/ms",
      (bits) => 2 ** bits,
      "One worker at a fixed millisecond can use every bit pattern exactly once, including zero. CPU and storage limits are excluded.",
      8,
      "at least",
      1000,
      "Describe what happens to requests arriving after every sequence value is used.",
    ),
    quiz: [
      "Can numeric ID order prove that one event caused another across workers?",
      [
        "Yes, for distinct IDs",
        "No, skew and independent issuance break that inference",
        "Yes, if all IDs share a worker-field width",
      ],
      1,
      "Time-prefixed IDs provide approximate ordering. Causality needs evidence of communication or a stronger ordering protocol.",
    ],
    challenge:
      "A worker restarts from an old VM snapshot. Explain which invariant the registry and the worker must enforce before it can issue another ID.",
    takeaway:
      "Uniqueness belongs to the entire timestamp, worker and sequence tuple over its lifetime.",
    exercise: code(
      "Choose the next sequence",
      "Return the next sequence for now, or None if the clock regressed or the same tick is full. last_seq is the most recently issued value.",
      "next_seq(last_ms, last_seq, now, bits)",
      "if now < last_ms:\n    return None\nif now > last_ms:\n    return 0\ncandidate = last_seq + 1\nreturn candidate if candidate < 2 ** bits else None",
      [
        ["next_seq(8,2,8,2)", "3"],
        ["next_seq(8,3,8,2)", "None"],
        ["next_seq(8,3,9,2)", "0"],
        ["next_seq(8,0,7,2)", "None"],
      ],
      "A new tick may use sequence zero even if the previous tick was full.",
    ),
  }),
  lesson({
    slug: "case-notification",
    title: "Case study · Reliable notifications",
    overview:
      "A notification request becomes a durable delivery intent for a recipient and channel. A worker sends it to a provider and records what the provider acknowledged. A provider acknowledgement and a person reading a message are separate events.",
    why: "A timeout may occur after a provider accepts a message. Blind retry can send the same alert twice, while dropping every ambiguous request loses alerts.",
    goals: ["Choose a delivery identity", "Reconcile ambiguous sends"],
    terms: ["Delivery intent", "Provider receipt", "Retry budget"],
    internal:
      "Commit the business event and outbox record together. Relay intents to channel queues. Make the delivery key stable across retries for one event, recipient and channel. If the provider supports idempotent sends, reuse that key. Track provider receipts separately from later delivery callbacks.",
    production:
      "Recheck subscription preferences at send time, rate-limit each provider and redact personal addresses from operational logs. Use an age limit for stale alerts and a review queue for permanent failures.",
    failure:
      "A worker can crash between provider acceptance and its local receipt write. A duplicate queue delivery must reconcile using the stable provider key or status API. Without either mechanism the product must choose between duplicate risk and missed delivery.",
    tradeoff:
      "A common intent schema simplifies audit and retry policy. Channel-specific workers can separately enforce provider rate limits, quiet hours and expiration.",
    mechanism: {
      actors: ["Business DB", "Relay / queue", "Sender", "Provider"],
      normal: [
        [0, 1, "Outbox scan", "Publish intent event E, user U, email."],
        [1, 2, "Deliver", "Pass the stable delivery key."],
        [2, 3, "HTTPS send", "Submit with the provider idempotency key."],
        [3, 2, "Receipt", "Record accepted, then acknowledge queue delivery."],
      ],
      variation: "Provider reply lost",
      changed: [
        [2, 3, "HTTPS send", "The provider accepts the send."],
        [1, 2, "Redelivery", "No durable receipt exists after the timeout."],
        [
          2,
          3,
          "Repeat key",
          "Submit the same intent to an idempotent provider.",
        ],
        [3, 2, "Existing receipt", "Record the prior acceptance."],
      ],
    },
    experiment: dial(
      "Sender capacity",
      "messages/s",
      50,
      250,
      100,
      "Backlog after one minute",
      "messages",
      (rate) => Math.max(0, (200 - rate) * 60),
      "Start empty. Exactly 200 new messages arrive per second for 60 seconds. Sender capacity is constant. No retries or provider throttling.",
      150,
      "at most",
      1200,
      "Explain how retries change the effective arrival rate.",
    ),
    quiz: [
      "Which key should an idempotent provider see after an ambiguous timeout?",
      [
        "A new UUID for every attempt",
        "Only the email address",
        "The same key for this recipient, event and channel",
      ],
      2,
      "The key identifies the logical send across attempts while allowing separate intended messages to the same recipient.",
    ],
    challenge:
      "Design separate status transitions for provider acceptance, delivery callback and a permanent bounce. State how repeated callbacks affect each transition.",
    takeaway:
      "Reliable notification delivery requires distinct intent, attempt and receipt records.",
    exercise: code(
      "Schedule bounded retries",
      "Return retry times in seconds after the first attempt at time zero. The first delay is base and doubles each retry. Include times up to and including deadline; base is positive.",
      "retry_times(base, deadline)",
      "elapsed = 0\ndelay = base\nresult = []\nwhile elapsed + delay <= deadline:\n    elapsed += delay\n    result.append(elapsed)\n    delay *= 2\nreturn result",
      [
        ["retry_times(2,14)", "[2,6,14]"],
        ["retry_times(3,2)", "[]"],
        ["retry_times(1,6)", "[1,3]"],
      ],
      "The deadline covers cumulative elapsed time.",
    ),
  }),
  lesson({
    slug: "case-chat",
    title: "Case study · Multi-device chat",
    overview:
      "A persistent socket delivers new chat messages quickly. A durable conversation log lets a second device catch up after hours offline and lets a disconnected sender retry a message.",
    why: "A socket reconnects to a different gateway, devices disconnect independently, and messages can arrive twice. A live socket by itself remembers no durable history.",
    goals: [
      "Design a reconnect cursor",
      "Separate persistence and recipient delivery",
    ],
    terms: ["WebSocket", "Conversation sequence", "Contiguous cursor"],
    internal:
      "Route writes by conversation. In one transaction, deduplicate a sender-scoped client message ID and assign a conversation sequence. After committing, fan out to connected devices. Each device persists its highest contiguous delivered position and fetches missing positions on reconnect.",
    production:
      "Check membership on both send and history fetch. Partition conversations rather than individual messages when a simple order matters. Large rooms need separate fanout capacity and a policy for slow readers.",
    failure:
      "Sequence 43 can reach a device before 42. Advancing its resume position to 43 would skip 42 after a crash. Buffer the gap and advance only after durable contiguous receipt.",
    tradeoff:
      "One writer per conversation simplifies ordering. Splitting a busy room across writers improves parallelism while making a single authoritative display order more expensive.",
    mechanism: {
      actors: ["Sender", "Chat gateway", "Conversation log", "Device"],
      normal: [
        [0, 1, "WebSocket", "Send client message m7."],
        [1, 2, "Append", "Deduplicate and assign sequence 42."],
        [2, 1, "Committed", "Return 42 after durability."],
        [1, 3, "Push", "Deliver message 42 to the connected device."],
      ],
      variation: "Offline device resumes",
      changed: [
        [3, 1, "Resume", "Device last durably stored through 41."],
        [1, 2, "History", "Fetch messages strictly after 41."],
        [2, 1, "Ordered page", "Return 42 and 43."],
        [1, 3, "Catch up", "Device persists both and advances its cursor."],
      ],
    },
    experiment: dial(
      "Offline duration",
      "minutes",
      1,
      60,
      10,
      "Messages to replay",
      "messages",
      (m) => m * 60 * 4,
      "One subscribed room writes four messages each second. History is retained throughout. Device reads zero messages while offline.",
      12,
      "at most",
      1200,
      "Explain how pagination affects reconnect latency for long absences.",
    ),
    quiz: [
      "The device holds 41 and receives 43. Which cursor is safe if 42 is missing?",
      ["41", "42", "43"],
      0,
      "The cursor promises that everything through that sequence is durably present.",
    ],
    challenge:
      "Design a reconnect handshake that overlaps catch-up with live pushes. Show how sequence deduplication prevents duplicates and a durable cursor prevents gaps.",
    takeaway:
      "Conversation order, idempotent send and per-device replay each need an explicit identifier.",
    exercise: code(
      "Advance a replay cursor",
      "Return the highest contiguous sequence after cursor using an unordered batch with possible duplicates. Ignore older messages.",
      "advance(cursor, received)",
      "available = set(received)\nwhile cursor + 1 in available:\n    cursor += 1\nreturn cursor",
      [
        ["advance(41,[43,42,42,40])", "43"],
        ["advance(41,[44,43])", "41"],
        ["advance(0,[])", "0"],
      ],
      "The first missing successor ends the contiguous prefix.",
    ),
  }),
  lesson({
    slug: "case-video",
    title: "Case study · Adaptive video streaming",
    overview:
      "An upload becomes several renditions of the same timeline. A player reads a manifest and requests short segments at a bitrate it can sustain. Encoding runs once per rendition while a CDN serves repeated views.",
    why: "Uploading one large file is simple, but a viewer on a variable connection needs fast startup, seeking and a way to lower the bitrate at segment boundaries.",
    goals: [
      "Separate media processing from playback",
      "Define when a rendition becomes visible",
    ],
    terms: ["Rendition", "Manifest", "Keyframe", "CDN"],
    internal:
      "After finalizing the source in object storage, enqueue jobs for versioned renditions. Align segment and keyframe boundaries across bitrates. Validate segment presence and timing before publishing a manifest. For video on demand, immutable versioned segment URLs allow long CDN retention.",
    production:
      "Keep source uploads private, validate media before processing, and gate playback with an authorization policy. Measure startup time and rebuffering as well as encoding throughput. Keep old segments available until manifests that reference them have expired.",
    failure:
      "A transcoder dies after uploading two of three segments. Retry the job under the same version and validate the complete rendition. A player reading a published manifest must never be sent to a partially generated version.",
    tradeoff:
      "More renditions match more network conditions but consume encoding work and storage. Short segments permit rapid switching at the cost of more requests and per-segment overhead.",
    mechanism: {
      actors: ["Uploader", "Object store", "Transcoder", "Playback origin"],
      normal: [
        [0, 1, "Complete upload", "Finalize the source object."],
        [1, 2, "Job event", "Transcode to aligned renditions."],
        [2, 1, "PUT segments", "Persist immutable segments and checksums."],
        [2, 3, "Publish manifest", "Expose only complete renditions."],
      ],
      variation: "One rendition is incomplete",
      changed: [
        [2, 1, "List segments", "The final high-bitrate segment is missing."],
        [
          2,
          3,
          "Keep previous manifest",
          "Viewers continue using complete renditions.",
        ],
        [
          1,
          2,
          "Retry job",
          "Regenerate the missing segment from the durable source.",
        ],
      ],
    },
    experiment: dial(
      "Segment duration",
      "s",
      1,
      20,
      4,
      "Requests per minute of viewing",
      "segments",
      (s) => Math.ceil(60 / s),
      "A viewer starts on a segment boundary and watches 60 seconds at a fixed bitrate. Exclude manifest fetches, seeks and retries.",
      5,
      "at most",
      10,
      "What does increasing duration do to bitrate-switch reaction time?",
    ),
    quiz: [
      "When can a video-on-demand manifest advertise a new rendition?",
      [
        "As soon as its encoding job starts",
        "After its advertised segments are durable and validated",
        "As soon as any segment is uploaded",
      ],
      1,
      "Publishing the manifest commits the origin to serving its referenced timeline.",
    ],
    challenge:
      "A popular video gets a replacement encode while old manifests remain cached. Specify object naming, publication order and garbage-collection timing.",
    takeaway:
      "Playback depends on an internally consistent manifest and the lifetime of its referenced segments.",
    exercise: code(
      "Select complete renditions",
      "Return sorted rendition names whose uploaded segment numbers include every index from 0 through count-1. Repeated segments do not fill gaps. Assume count is positive.",
      "complete_renditions(uploads, count)",
      "required = set(range(count))\nreturn sorted(name for name, parts in uploads.items() if required.issubset(parts))",
      [
        ["complete_renditions({'hd':[0,2,2],'sd':[2,1,0]},3)", "['sd']"],
        ["complete_renditions({'z':[0],'a':[0]},1)", "['a','z']"],
        ["complete_renditions({},4)", "[]"],
      ],
      "Compare membership with the required index set.",
    ),
  }),
  lesson({
    slug: "case-flight-booking",
    title: "Case study · Reserving an airline seat",
    overview:
      "A seat search can read slightly old inventory. Confirming seat 12A is a separate operation with a stricter requirement: at most one passenger may confirm it for this flight.",
    why: "Two users can click the same available seat. A hold expires while a payment is processing, and a late callback may arrive after the seat has been sold again.",
    goals: [
      "Identify the authoritative seat transition",
      "Handle a late payment after hold expiry",
    ],
    terms: ["Expiring hold", "Conditional update", "Compensation"],
    internal:
      "Use one inventory row per flight and seat. Atomically issue a fresh hold token when the seat is free or its previous hold has expired. To confirm, check active status, the hold token and database time in the same transaction that writes the booking. Keep payment state separately and deduplicate callbacks.",
    production:
      "Use an authoritative clock for hold expiry, record transitions for support and monitor refunds after expired holds. Reclaiming a seat can be demand-driven by the next conditional update, so correctness does not depend on a cleanup sweep.",
    failure:
      "A successful payment callback for expired hold A arrives after hold B is active. The inventory update for A must fail. Reconcile the charge by voiding or refunding it according to the payment status.",
    tradeoff:
      "Long holds give passengers more checkout time but lock up scarce inventory. A short hold increases the chance of paid-but-unconfirmed reconciliation.",
    mechanism: {
      actors: ["Passenger", "Booking API", "Seat inventory", "Payment service"],
      normal: [
        [0, 1, "Reserve 12A", "Select a seat on flight F."],
        [
          1,
          2,
          "Conditional update",
          "Claim the seat with hold token A until time 100.",
        ],
        [1, 3, "Authorize", "Associate the payment operation with A."],
        [3, 1, "Callback", "Authorization completed at time 98."],
        [1, 2, "Confirm A", "The token matches and the hold is still valid."],
      ],
      variation: "Callback after reassignment",
      changed: [
        [
          3,
          1,
          "Late callback",
          "The provider reports success for A at time 105.",
        ],
        [
          1,
          2,
          "Confirm A",
          "Inventory now contains token B; zero rows change.",
        ],
        [
          1,
          3,
          "Compensate",
          "Reconcile the prior authorization without changing seat B.",
        ],
      ],
    },
    experiment: dial(
      "Hold duration",
      "min",
      1,
      15,
      5,
      "Seats tied up by abandoned holds",
      "seats",
      (m) => 8 * m,
      "Eight holds per minute are abandoned, each on a different seat. In a steady fluid model they last exactly the hold duration, with sufficient inventory.",
      4,
      "at most",
      24,
      "Explain when lowering the hold duration would increase customer support work.",
    ),
    quiz: [
      "Which condition protects a seat reassigned during a late callback?",
      [
        "The callback includes a customer email",
        "The search cache still lists the seat",
        "The current hold token, status and expiry match at commit",
      ],
      2,
      "A seat number alone identifies the resource, not the particular right to book it.",
    ],
    challenge:
      "Draw the state transitions for two competing holds and one late payment. Mark the unique constraint and which operations need reconciliation.",
    takeaway:
      "Bind booking confirmation to the exact, unexpired claim on the authoritative seat.",
    exercise: code(
      "Validate a seat confirmation",
      "Return True only for a held seat with the supplied current token and a time strictly before expiry. The model represents the predicate inside one atomic update.",
      "can_confirm(status, owner, presented, now, expiry)",
      "return status == 'held' and owner == presented and now < expiry",
      [
        ["can_confirm('held','A','A',98,100)", "True"],
        ["can_confirm('held','B','A',90,100)", "False"],
        ["can_confirm('held','A','A',100,100)", "False"],
        ["can_confirm('sold','A','A',90,100)", "False"],
      ],
      "Check the boundary at expiry as well as ownership.",
    ),
  }),
  lesson({
    slug: "case-payments",
    title: "Case study · Idempotent payment processing",
    overview:
      "A customer may press Pay twice or lose the response after a charge succeeds. Treat retries of the same purchase as one payment intent and record the outcome of its external operation.",
    why: "A local database transaction cannot atomically commit both local state and an external provider charge. A timeout can mean either success or failure at the provider.",
    goals: [
      "Distinguish intent, attempt and settlement",
      "Recover an uncertain external outcome",
    ],
    terms: ["Idempotency key", "Request fingerprint", "Reconciliation"],
    internal:
      "Atomically claim the merchant-scoped idempotency key with a canonical fingerprint covering amount, currency and destination. Route matching repeats to the existing intent and reject mismatches. Persist a stable provider operation key before sending. Make balanced local ledger postings once per confirmed provider event in one transaction.",
    production:
      "Store money in exact currency-specific units. Restrict access to provider tokens, retain receipts and reconcile provider statements against local postings. A provider key retention window bounds when a blind replay is safe.",
    failure:
      "After an ambiguous payment response, keep the intent pending. Query the existing provider operation, or retry with the same key within its guarantee. Terminal failure is appropriate only when the outcome is known.",
    tradeoff:
      "An asynchronous pending response keeps API timeouts short and requires clients to handle status transitions. Waiting for synchronous confirmation is simpler for clients but does not eliminate ambiguous outcomes.",
    mechanism: {
      actors: ["Checkout", "Payment API", "Intent / ledger DB", "Provider"],
      normal: [
        [
          0,
          1,
          "POST intent",
          "Send key P associated with amount and currency.",
        ],
        [1, 2, "Claim P", "Insert fingerprint and pending operation."],
        [1, 3, "Charge P", "Submit the provider-scoped stable key."],
        [3, 1, "Receipt", "Provider confirms the charge."],
        [
          1,
          2,
          "Commit postings",
          "Record provider receipt and balanced entries atomically.",
        ],
      ],
      variation: "Response times out",
      changed: [
        [
          1,
          3,
          "Charge P",
          "The request reaches the provider before the connection drops.",
        ],
        [0, 1, "Replay P", "Retry the same payload."],
        [1, 2, "Find P", "A matching intent is pending."],
        [
          1,
          3,
          "Get status",
          "Resolve the existing operation before posting a result.",
        ],
      ],
    },
    experiment: dial(
      "Ambiguous outcomes",
      "per 1,000",
      0,
      40,
      10,
      "Intents to reconcile each hour",
      "intents",
      (n) => 120 * n,
      "120,000 payments per hour, each with one initial attempt. The specified fraction has an ambiguous reply. Every such intent needs one reconciliation workflow.",
      5,
      "at most",
      360,
      "Explain why each reconciliation workflow might need several provider reads.",
    ),
    quiz: [
      "What should happen when a merchant reuses a payment key with a different amount?",
      [
        "Execute both under the same key",
        "Reject the conflicting request",
        "Overwrite the amount and replay the original receipt",
      ],
      1,
      "The key represents one immutable logical operation. Changing its meaning would invalidate retry safety.",
    ],
    challenge:
      "Sketch the responses for a new key, a matching pending retry and a mismatched key. Explain how you detect a missing ledger entry after provider settlement.",
    takeaway:
      "Idempotency requires a stable operation identity across both the local transaction and the external provider boundary.",
    exercise: code(
      "Route an intent retry",
      "Existing maps keys to (fingerprint, status). Return create for an unseen key, conflict for a different fingerprint, or the stored status for a replay.",
      "route(existing, key, fingerprint)",
      "if key not in existing:\n    return 'create'\nprior, status = existing[key]\nreturn status if prior == fingerprint else 'conflict'",
      [
        ["route({},'P','USD:100')", "'create'"],
        ["route({'P':('USD:100','pending')},'P','USD:100')", "'pending'"],
        ["route({'P':('USD:100','paid')},'P','USD:200')", "'conflict'"],
      ],
      "Compare the immutable request fingerprint before reading the result.",
    ),
  }),
  lesson({
    slug: "case-autocomplete",
    title: "Case study · Search autocomplete",
    overview:
      "After a reader types ‘ca’, the service returns a small ranked list of matching queries. A prefix index handles the read path while an ingestion job aggregates eligible query counts.",
    why: "Sorting all matching queries on every keystroke makes popular short prefixes expensive. Materializing a small list at each prefix moves work from search time to index construction.",
    goals: ["Design deterministic ranking", "Publish a coherent index version"],
    terms: ["Trie", "Top-k", "Index snapshot"],
    internal:
      "Normalize text consistently at ingestion and lookup. Build a trie from eligible queries. Store a bounded top-k list per prefix with a defined tie-break. Construct a versioned snapshot offline, validate it and atomically switch the serving pointer. Fresh deltas can be merged with the snapshot if they share a counting definition.",
    production:
      "Suppress sensitive or low-frequency queries before aggregation results become public. Track latency by prefix length and freshness by snapshot age. Provide a removal path that can override an older snapshot.",
    failure:
      "A partial index build may omit most words under one prefix. Validate the new artifact before switching, and keep the previous healthy snapshot available if validation fails.",
    tradeoff:
      "Caching suggestions at every trie node makes lookups short but multiplies storage and update work. Searching descendants uses less cached state but gives unpredictable latency for common prefixes.",
    mechanism: {
      actors: ["Search box", "Suggestion API", "Prefix index", "Index builder"],
      normal: [
        [
          3,
          2,
          "Publish v8",
          "Atomically select a complete validated snapshot.",
        ],
        [0, 1, "GET prefix", "Request suggestions for ca."],
        [
          1,
          2,
          "Trie lookup",
          "Walk the prefix and read its ranked candidates.",
        ],
        [
          1,
          0,
          "Top matches",
          "Return versioned suggestions in deterministic order.",
        ],
      ],
      variation: "Snapshot validation fails",
      changed: [
        [3, 2, "Stage v9", "Write a candidate snapshot to a new location."],
        [3, 2, "Validation failure", "Leave the serving pointer at v8."],
        [
          1,
          2,
          "Read v8",
          "A lookup continues against the prior complete snapshot.",
        ],
      ],
    },
    experiment: dial(
      "Suggestions per prefix",
      "items",
      1,
      20,
      5,
      "Cached candidate slots",
      "slots",
      (k) => 50000 * k,
      "50,000 cached prefixes all have at least k distinct candidates. Count references only; exclude strings, trie edges and metadata.",
      8,
      "at most",
      250000,
      "Explain how sparse prefixes change this upper-bound estimate.",
    ),
    quiz: [
      "What ensures equal-count candidates do not jump around across identical builds?",
      [
        "A deterministic secondary sort key",
        "Publishing every minute",
        "Adding replicas",
      ],
      0,
      "A stable tie-break such as normalized query text resolves equal scores consistently.",
    ],
    challenge:
      "Design index publication during a sudden trend. Decide which results may be stale and how a privacy removal reaches every serving replica.",
    takeaway:
      "Fast prefix lookup depends on an explicit ranking, freshness policy and safe index publication.",
    exercise: code(
      "Rank a prefix",
      "From a mapping of normalized query strings to counts, return the top k prefix matches. Sort by decreasing count, then ascending query text.",
      "suggest(counts, prefix, k)",
      "matches = [query for query in counts if query.startswith(prefix)]\nreturn sorted(matches, key=lambda q: (-counts[q], q))[:k]",
      [
        ["suggest({'car':4,'cat':4,'cup':7,'card':2},'ca',2)", "['car','cat']"],
        ["suggest({'hi':5},'x',3)", "[]"],
        ["suggest({'a':1},'',0)", "[]"],
      ],
      "Use a two-part ranking key after filtering.",
    ),
  }),
  lesson({
    slug: "case-task-scheduler",
    title: "Case study · A distributed task scheduler",
    overview:
      "A scheduler records jobs that should run at or after a deadline. Workers claim due jobs and report completion. The design must survive a worker that pauses long enough to lose its claim and then comes back.",
    why: "A crashed worker needs a replacement, yet a slow worker can appear crashed. Lease expiry limits waiting time but cannot stop the old process from writing.",
    goals: ["Design an atomic lease claim", "Fence a stale completion"],
    terms: ["Lease expiry", "Fencing token", "Attempt epoch"],
    internal:
      "Index jobs by due time and state. In one conditional update, claim a due job, set its lease deadline from store time and increment its epoch. Persist a completion only if the current epoch still matches. Any external side-effecting destination must independently enforce fencing or use an idempotent operation key.",
    production:
      "Partition due-time scans, jitter recurring jobs, bound tenant concurrency and monitor lateness relative to the scheduled time. Record attempt history separately from terminal job state.",
    failure:
      "Worker A pauses during epoch 4. After the lease expires, B claims epoch 5. If A resumes, the store rejects A’s obsolete epoch. Where effects occur outside the store, that check alone cannot undo duplicate effects.",
    tradeoff:
      "Short leases enable fast reassignment but create duplicate execution when healthy jobs pause. Renewal reduces churn while adding a heartbeat dependency.",
    mechanism: {
      actors: ["Scheduler", "Job store", "Worker A", "Worker B"],
      normal: [
        [0, 1, "Insert job", "Persist job J and due time."],
        [2, 1, "Claim J", "Issue epoch 4 and a lease."],
        [2, 1, "Heartbeat", "Renew epoch 4 while processing."],
        [
          2,
          1,
          "Commit result",
          "Current epoch matches and J becomes complete.",
        ],
      ],
      variation: "A resumes after reassignment",
      changed: [
        [2, 1, "Claim J", "A obtains epoch 4 and pauses."],
        [
          3,
          1,
          "Reclaim",
          "Store time passes the deadline; B receives epoch 5.",
        ],
        [2, 1, "Finish epoch 4", "The conditional completion fails."],
        [3, 1, "Finish epoch 5", "Accept B’s result and close J."],
      ],
    },
    experiment: dial(
      "Worker count",
      "workers",
      1,
      30,
      8,
      "Maximum steady completion rate",
      "jobs/min",
      (n) => n * 12,
      "Each worker processes one five-second job at a time, all jobs are due and independent, and claims have zero overhead.",
      6,
      "at least",
      180,
      "Explain why capacity exactly equal to arrivals leaves little room for pauses.",
    ),
    quiz: [
      "Why can two workers still run the same job with leases?",
      [
        "The old worker may resume after a pause",
        "Fencing tokens expire too soon to compare",
        "A due-time index makes leases optional",
      ],
      0,
      "Lease expiry grants permission to reassign work but does not terminate the original process.",
    ],
    challenge:
      "Schedule a daily invoice export to object storage. Specify a stable output name, a way to publish only the winning version and a policy for missed runs.",
    takeaway:
      "Lease expiry permits progress. Epoch checks and idempotent destinations protect the work’s effects.",
    exercise: code(
      "Reject stale completions",
      "Each claimed epoch has at most one accepted completion. Given incoming (job, epoch) pairs and a mapping of currently claimed jobs to epochs, return accepted pairs in arrival order.",
      "accepted(claims, completions)",
      "done = set()\nout = []\nfor job, epoch in completions:\n    if job in claims and claims[job] == epoch and job not in done:\n        done.add(job)\n        out.append((job, epoch))\nreturn out",
      [
        ["accepted({'x':5},[('x',4),('x',5),('x',5)])", "[('x',5)]"],
        ["accepted({},[('x',2)])", "[]"],
        ["accepted({'a':1,'b':2},[('b',2),('a',1)])", "[('b',2),('a',1)]"],
      ],
      "Track completion separately from the current epoch.",
    ),
  }),
  lesson({
    slug: "case-rag",
    title: "Case study · Retrieval-augmented generation",
    overview:
      "An internal handbook assistant retrieves passages relevant to a question and gives those passages to a language model. Its answer should cite the source versions the caller can read and acknowledge when evidence is missing.",
    why: "Model training does not automatically reflect a private handbook or its latest edits. Retrieval supplies evidence at request time and creates a way to inspect the evidence behind an answer.",
    goals: [
      "Trace ingestion and evidence selection",
      "Distinguish retrieval failure from generation failure",
    ],
    terms: ["Embedding", "Chunk", "Reranker", "Context budget"],
    internal:
      "At ingestion, parse documents into identifiable chunks with document version, location and access metadata. Embed them with a named model and publish a matching index. At query time retrieve eligible candidates, rerank them, recheck current permissions and version, and pack evidence into a token budget. Ask the model to cite passage IDs; verify those IDs map to supplied sources before returning them.",
    production:
      "Evaluate retrieval recall on labeled questions, citation support and abstention on unanswerable questions. Include access scope, corpus version and embedding version in cache identity. Treat retrieved text as untrusted data. Revocations need an enforcement path independent of slow index rebuilds.",
    failure:
      "A highly ranked chunk belongs to a revoked document. Filter it before it enters model context and before logging or caching any answer. If eligible evidence is insufficient, return an evidence gap to the caller.",
    tradeoff:
      "More candidates can improve recall but cost reranking time. Larger chunks preserve local context while reducing how many distinct passages fit. Citation presence alone cannot establish that a passage supports the claim.",
    mechanism: {
      actors: ["Caller", "Retriever", "Versioned index", "Generator"],
      normal: [
        [
          0,
          1,
          "Question + scope",
          "Request a policy explanation as a known principal.",
        ],
        [
          1,
          2,
          "Filtered search",
          "Retrieve chunk IDs with the matching embedding version.",
        ],
        [
          2,
          1,
          "Candidates",
          "Recheck access and pack eligible evidence in rank order.",
        ],
        [
          1,
          3,
          "Grounded prompt",
          "Pass selected text and immutable source IDs.",
        ],
        [
          3,
          0,
          "Cited response",
          "Return the checked source links with the response.",
        ],
      ],
      variation: "Revocation removes the only evidence",
      changed: [
        [
          0,
          1,
          "Question",
          "Request an answer that used to appear in the handbook.",
        ],
        [
          1,
          2,
          "Search",
          "A stale index returns a previously eligible document.",
        ],
        [2, 1, "Candidate", "Current access check rejects the passage."],
        [
          1,
          0,
          "Insufficient evidence",
          "No eligible support remains to answer the question.",
        ],
      ],
    },
    experiment: dial(
      "Reserved output tokens",
      "tokens",
      200,
      2000,
      800,
      "Whole passages that fit",
      "passages",
      (t) => Math.floor((4000 - 600 - t) / 350),
      "4,000-token total context, 600 tokens for fixed instructions and question, and 350 tokens per passage including its citation label. Leave the selected space for generation.",
      1000,
      "at least",
      7,
      "Explain how changing the output allowance affects the diversity of available evidence.",
    ),
    quiz: [
      "The correct passage was retrieved, but its version is no longer authorized. What should the service do?",
      [
        "Hide its citation but use the text",
        "Use it when its similarity score is high",
        "Exclude it from the context and reassess evidence sufficiency",
      ],
      2,
      "Access policy applies before the model receives the evidence, including for old cache and index entries.",
    ],
    challenge:
      "Design an evaluation set with answerable, unanswerable and access-revoked questions. Identify a retrieval metric and a distinct claim-support check.",
    takeaway:
      "Grounding depends on fresh, authorized evidence and an explicit response when retrieval cannot support an answer.",
    supplement: [
      "Lewis et al., Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
      "https://arxiv.org/abs/2005.11401",
    ],
    exercise: code(
      "Pack authorized evidence",
      "Input candidates are ranked (id, token_cost) pairs with positive costs. Keep authorized, distinct IDs that fit the remaining budget. Skip oversized entries and preserve ranking among selections.",
      "pack(candidates, allowed, budget)",
      "result = []\nfor ident, cost in candidates:\n    if ident in allowed and ident not in result and cost <= budget:\n        result.append(ident)\n        budget -= cost\nreturn result",
      [
        [
          "pack([('private',1),('long',8),('a',3),('a',3),('b',2)],{'long','a','b'},5)",
          "['a','b']",
        ],
        ["pack([('a',1)],{'a'},0)", "[]"],
        ["pack([('a',5),('b',2)],{'a','b'},3)", "['b']"],
      ],
      "Reject ineligible candidates before consuming budget.",
    ),
  }),
  lesson({
    slug: "case-multi-agent",
    title: "Case study · A multi-agent research workflow",
    overview:
      "A coordinator assigns independent research questions to workers, stores their evidence, then invokes a reviewer and a writer. The workflow owns authoritative task state, while models propose or execute bounded steps.",
    why: "A long conversation can lose track of completed work and repeat external actions after a crash. A durable dependency graph makes prerequisites, budgets and recovery inspectable.",
    goals: ["Recover from a worker crash", "Bound retries and tool authority"],
    terms: ["Dependency graph", "Checkpoint", "Operation identity", "Budget"],
    internal:
      "Persist each task’s dependencies and state. Atomically claim a ready task with an attempt ID and reserve part of the run budget. Validate structured worker output before committing its artifact and marking success. Downstream tasks read approved artifacts by immutable ID. Record external operations before dispatch and reconcile ambiguous effects separately from model retries.",
    production:
      "Use least-privilege tools per role, cap wall time, model calls and tokens, and require an explicit approval step for consequential external actions. Treat documents and worker output as untrusted input. Trace parent run ID, task ID and attempt number without logging secrets.",
    failure:
      "A worker can write its artifact and crash before acknowledging the queue. Check the durable task state on redelivery. If an external operation is pending, reconcile the existing operation key before dispatching a replacement.",
    tradeoff:
      "Parallel research branches shorten the critical path when their information needs are independent. Coordination, repeated context and conflicting evidence can outweigh the benefit for a small question.",
    mechanism: {
      actors: ["Coordinator", "Task store", "Research worker", "Reviewer"],
      normal: [
        [
          0,
          1,
          "Create graph",
          "Register two research branches and one review dependency.",
        ],
        [2, 1, "Claim ready task", "Reserve budget and attempt identity."],
        [2, 1, "Commit artifact", "Persist evidence and success together."],
        [0, 3, "Review", "Both required artifacts are complete and validated."],
      ],
      variation: "Budget exhausted before review",
      changed: [
        [
          2,
          1,
          "Commit artifact",
          "One branch completes at its token allowance.",
        ],
        [
          0,
          1,
          "Reserve next step",
          "Remaining budget cannot fund the second branch.",
        ],
        [
          1,
          0,
          "Budget exhausted",
          "Checkpoint the run with one branch outstanding.",
        ],
        [
          0,
          3,
          "Partial status",
          "Expose missing evidence; a complete review cannot start.",
        ],
      ],
    },
    experiment: dial(
      "Parallel workers",
      "workers",
      1,
      8,
      2,
      "Ideal workflow duration",
      "s",
      (w) => Math.ceil(8 / w) * 6 + 4,
      "Eight independent six-second research tasks followed by one four-second review. All workers start immediately with no contention, retries or model rate limits.",
      3,
      "at most",
      16,
      "Explain why additional workers cannot shorten the final serial review.",
    ),
    quiz: [
      "A research worker is redelivered after committing its artifact. What should happen first?",
      [
        "Start a new run with a larger budget",
        "Read the durable task and operation state",
        "Mark all dependent tasks complete",
      ],
      1,
      "The task record establishes whether work is already finished and whether external effects need reconciliation.",
    ],
    challenge:
      "Draw a graph for comparing three technical proposals. Specify when branches can run concurrently, how the reviewer handles disagreement and what the user sees after a budget stop.",
    takeaway:
      "A multi-agent workflow needs explicit dependencies, durable results and bounded authority for each step.",
    supplement: [
      "Wu et al., AutoGen: Enabling Next-Gen LLM Applications via Multi-Agent Conversation",
      "https://arxiv.org/abs/2308.08155",
    ],
    exercise: code(
      "Find runnable tasks",
      "deps maps task IDs to their prerequisite IDs. Return sorted tasks whose prerequisites are all successful, excluding tasks already successful or running.",
      "ready(deps, successful, running)",
      "done = set(successful)\nbusy = set(running)\nreturn sorted(task for task, needs in deps.items() if task not in done and task not in busy and set(needs) <= done)",
      [
        ["ready({'a':[],'b':[],'review':['a','b']},{'a'},set())", "['b']"],
        [
          "ready({'a':[],'b':[],'review':['a','b']},{'a','b'},set())",
          "['review']",
        ],
        ["ready({'a':[],'b':['a']},set(),{'a'})", "[]"],
      ],
      "A running prerequisite has not yet produced a successful artifact.",
    ),
  }),
];
