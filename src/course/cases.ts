import { lesson, dial, code } from "./unit.ts";
export const streams = lesson({
  slug: "stream-offsets",
  title: "Partitioned logs and consumer checkpoints",
  overview:
    "An order stream feeds both search and analytics. Each consumer group remembers its own progress, so one can replay history without making the other redo its work.",
  why: "Destructive consumption is inconvenient when several independent applications need the same events or when a view must be rebuilt.",
  goals: [
    "Explain ordering within one partition",
    "Choose when to checkpoint a consumer offset",
  ],
  terms: ["Partition", "Offset", "Consumer group"],
  internal:
    "An append gets the next offset within its partition. One group member processes that partition in order and stores the next offset to read. The search index and analytics jobs use different group identities. A move between workers resumes from the durable offset. Crash timing determines whether work repeats or gets skipped.",
  production:
    "Monitor consumer lag in both records and elapsed time. Retain data long enough for replay and recovery. Key by order ID when updates to one order need ordering. A hot key can saturate its partition.",
  failure:
    "Checkpointing offset 18 before the effect of record 17 is durable can skip an update on restart. Checkpointing after the effect can repeat it unless processing is idempotent or the effect and offset commit atomically.",
  tradeoff:
    "More partitions allow more parallel consumers. A global total order reduces parallelism and is often stronger than the business requirement.",
  mechanism: {
    actors: ["Producer", "Partition 0", "Worker", "Offset store"],
    normal: [
      [0, 1, "Append", "Assign offset 17 to an order update."],
      [1, 2, "Fetch", "Deliver record 17."],
      [2, 2, "Apply", "Persist its idempotent effect."],
      [2, 3, "Checkpoint", "Store 18 as the next offset to fetch."],
    ],
    variation: "Crash before checkpoint",
    changed: [
      [1, 2, "Fetch 17", "Read the first uncheckpointed record."],
      [2, 2, "Apply", "Persist the effect; crash before storing offset 18."],
      [3, 2, "Resume 17", "A replacement starts at the old checkpoint."],
      [2, 2, "Deduplicate", "Skip the repeated effect and then checkpoint 18."],
    ],
  },
  experiment: dial(
    "Consumers in group",
    "consumers",
    1,
    12,
    3,
    "Max active consumers",
    "consumers",
    (x) => Math.min(6, x),
    "Six partitions. Each partition has one owner in this group. A member can own several partitions. Ignore skew and rebalancing.",
    8,
    "at least",
    5,
    "Explain why adding a seventh member cannot speed this assignment.",
  ),
  quiz: [
    "Can two independent groups replay the same retained records?",
    [
      "Yes, using separate checkpoints",
      "Only before the first group reads",
      "Only if both start at the same time",
    ],
    0,
    "Reading a retained log advances the group checkpoint without consuming entries for other groups.",
  ],
  challenge:
    "Choose group concurrency for six partitions and plan recovery for processing that outlives retention.",
  takeaway:
    "Partition assignment sets the parallelism limit and checkpoints control replay.",
  exercise: code(
    "Resume the next unprocessed offset",
    "last_done is the last contiguous, durably applied offset, or None if nothing has been processed. Return the next offset starting from zero.",
    "resume(last_done)",
    "return 0 if last_done is None else last_done + 1",
    [
      ["resume(None)", "0"],
      ["resume(17)", "18"],
    ],
    "A next-to-read checkpoint is one past the completed prefix.",
  ),
});
export const cases = [
  lesson({
    slug: "case-url-shortener",
    title: "Case study · A durable URL shortener",
    overview:
      "Design two paths with different pressure: a write allocates a unique short code and a read redirects a visitor. A popular link can receive far more traffic than the entire write path.",
    why: "The code namespace, uniqueness rule, redirect policy and cache lifetime interact. A design that creates unique codes can still fail its takedown requirement.",
    goals: [
      "Size a namespace separately from storage",
      "Choose a redirect policy under a revocation deadline",
    ],
    terms: ["Base62", "Conditional insert", "Redirect cache"],
    internal:
      "Encode an allocated integer in a 62-character alphabet, or draw a random candidate and claim it using a unique conditional insert. Random candidates need collision handling. Resolve a code through a cache backed by a durable mapping. The owner may need to change or revoke the destination later.",
    production:
      "Specify whether custom aliases can be reused, track hot keys and size storage from creation rate and retention. For mutable links constrain cache headers and purge behavior at every cache you control.",
    failure:
      "A creation retry after a lost response may allocate another code for the same request. An idempotency key can recover the first mapping. A stale client-side redirect may outlive a successful server-side takedown.",
    tradeoff:
      "Sequential IDs avoid random collisions but expose ordering. Random codes obscure creation order while requiring more collision and enumeration analysis. Browser-cached redirects reduce origin traffic while weakening control over revocation.",
    mechanism: {
      actors: ["Browser", "Redirect API", "Cache", "Mapping DB"],
      normal: [
        [0, 1, "GET code", "Resolve code b7."],
        [1, 2, "Lookup", "No fresh mapping in cache."],
        [1, 3, "Read", "Fetch the active destination and expiry."],
        [1, 2, "Fill", "Cache the mapping within the revocation budget."],
        [1, 0, "302", "Return the chosen redirect and explicit cache policy."],
      ],
      variation: "Revoked code after cache expiry",
      changed: [
        [0, 1, "GET code", "Client requests b7."],
        [1, 2, "Miss", "Cached entry expired."],
        [1, 3, "Read", "Durable mapping is marked revoked."],
        [1, 0, "410", "Report that the link is gone."],
      ],
    },
    experiment: dial(
      "Short code length",
      "characters",
      1,
      8,
      4,
      "Namespace size",
      "codes",
      (n) => 62 ** n,
      "Fixed-length, case-sensitive base62 codes. All symbols allowed in each position. Namespace size is not the collision-free random issuance capacity.",
      3,
      "at least",
      100000000,
      "Explain why a large namespace still needs a uniqueness check when codes are random.",
    ),
    quiz: [
      "Which property prevents duplicate random codes under concurrent writes?",
      [
        "A larger cache",
        "A uniqueness constraint and conditional insert",
        "Checking existence in a stale read replica",
      ],
      1,
      "Atomic allocation handles two creators drawing the same candidate. An earlier existence check alone races.",
    ],
    challenge:
      "Choose a code length for 100 million mappings, design a collision retry, and justify your takedown behavior.",
    takeaway:
      "Separate namespace capacity, creation correctness, and redirect freshness.",
    exercise: code(
      "Size a fixed-length code",
      "Return the smallest positive length whose alphabet-sized namespace can hold count codes. Assume alphabet >= 2.",
      "length_for(count, alphabet)",
      "length = 1\nwhile alphabet ** length < count:\n    length += 1\nreturn length",
      [
        ["length_for(62,62)", "1"],
        ["length_for(63,62)", "2"],
        ["length_for(100000000,62)", "5"],
      ],
      "Check exact powers before increasing the length.",
    ),
  }),
  lesson({
    slug: "case-news-feed",
    title: "Case study · Fanout for a news feed",
    overview:
      "Publishing a post can either update many follower inboxes immediately or defer merging posts until someone opens a feed. Compare these paths for an ordinary account and a publisher with millions of followers.",
    why: "A uniform write strategy can create a queue spike when a celebrity posts. A uniform read strategy can make every timeline expensive.",
    goals: [
      "Compute fanout work per publication",
      "Define a hybrid policy and its consistency cost",
    ],
    terms: ["Fanout on write", "Fanout on read", "Materialized timeline"],
    internal:
      "Persist a canonical post before enqueueing fanout. Workers insert the post ID into follower inboxes idempotently. A hybrid design skips inbox expansion for selected high-fanout authors and merges their recent posts on read. A cursor must account for ordering and duplicates when combining sources.",
    production:
      "Track fanout queue age and time to visibility, and recheck access control when reading a post. Store IDs instead of whole post bodies to simplify edits and deletes. Define how to handle newly blocked authors and removed followers.",
    failure:
      "If a worker restarts mid-batch, some inboxes have already received the post. A unique (recipient, post) identifier prevents doubles during retry. A delayed queue produces inconsistent visibility across followers.",
    tradeoff:
      "Push shifts work to publication and makes reads cheap. Pull avoids writing unused inboxes while increasing read-time work. The best threshold depends on active followers and feed-open frequency.",
    mechanism: {
      actors: ["Publisher", "Post DB", "Fanout queue", "Inbox", "Reader"],
      normal: [
        [0, 1, "Publish", "Persist canonical post P."],
        [1, 2, "Event", "Schedule follower batches for P."],
        [2, 3, "Insert IDs", "Add a unique (recipient,P) entry per follower."],
        [4, 3, "Read feed", "Fetch a short ordered list of post IDs."],
        [4, 1, "Hydrate", "Read current content and permissions."],
      ],
      variation: "Pull for a celebrity",
      changed: [
        [
          0,
          1,
          "Publish",
          "Persist celebrity post P without expanding follower inboxes.",
        ],
        [4, 3, "Read", "Fetch materialized ordinary-author posts."],
        [4, 1, "Pull", "Fetch recent posts from followed celebrity accounts."],
        [4, 4, "Merge", "Deduplicate, order and paginate the combined feed."],
      ],
    },
    experiment: dial(
      "Recipients of one post",
      "thousand followers",
      1,
      100,
      20,
      "Fanout drain time",
      "s",
      (x) => (x * 1000) / 5000,
      "A worker pool applies 5,000 inbox entries/s. Assume no other writes, retries or query time.",
      45,
      "at most",
      5,
      "Explain how competing posts or inactive followers change your push threshold.",
    ),
    quiz: [
      "Which measurement reveals a slow fanout pipeline most directly?",
      [
        "Post ID length",
        "Size of a CSS bundle",
        "Delay from publish to visibility in follower inboxes",
      ],
      2,
      "An accepted post can take substantial time to reach its followers. Measure the user-visible delay.",
    ],
    challenge:
      "Choose a push threshold for a five-second visibility target and describe how to merge the remaining authors on read.",
    takeaway:
      "Treat a feed as a derived view with an explicit freshness budget.",
    exercise: code(
      "Merge two feed sources",
      "Each input contains (timestamp, post_id) tuples. Deduplicate identical pairs and return the newest limit IDs, breaking ties by descending ID.",
      "merge(push, pull, limit)",
      "entries = sorted(set(push + pull), reverse=True)\nreturn [post for _, post in entries[:limit]]",
      [
        ['merge([(2,"a")],[(2,"a"),(3,"b")],2)', '["b","a"]'],
        ['merge([],[(1,"x")],0)', "[]"],
      ],
      "The same canonical post has a stable timestamp and ID.",
    ),
  }),
  lesson({
    slug: "case-inference",
    title: "Case study · Batched model inference",
    overview:
      "An inference server admits prompts to a GPU, computes their first token and decodes the rest incrementally. Compare the user’s first-token wait with the throughput of the entire batch.",
    why: "Batching shares compute across requests, but active sequences compete for memory. An admission policy must consider prompt length, output growth and waiting time together.",
    goals: [
      "Separate prefill from decode",
      "Budget KV-cache capacity and interpret first-token latency",
    ],
    terms: ["Prefill", "Decode", "KV cache"],
    internal:
      "Prefill processes input tokens and builds attention keys and values. Subsequent decode steps reuse that state and extend it. A continuous batch can admit new requests as sequences finish, subject to memory and compute budgets. Allocating KV blocks as needed reduces waste from reserving every sequence’s maximum length.",
    production:
      "Measure prompt and output lengths, time to first token, inter-token gaps, completed requests and generated tokens per second. Use cancellation to release resources. Profile the actual model, device and scheduler separately from this simplified model.",
    failure:
      "A long prompt can monopolize prefill work. Overcommitting KV memory can force eviction, recomputation or rejection. Each changes observed latency.",
    tradeoff:
      "Large batches may improve utilization and increase scheduling delay. Reserving worst-case memory simplifies admission but can leave the GPU underused.",
    mechanism: {
      actors: ["Client", "Request queue", "Scheduler", "GPU", "KV cache"],
      normal: [
        [0, 1, "Prompt", "Submit a prompt with an output limit."],
        [1, 2, "Admit", "A batch slot and sufficient KV space are available."],
        [2, 3, "Prefill", "Process the prompt and emit the first token."],
        [3, 4, "Store", "Hold keys and values for this active sequence."],
        [3, 4, "Decode", "Reuse and extend cached state on subsequent tokens."],
        [
          3,
          0,
          "Finish",
          "Deliver final output and release the sequence memory.",
        ],
      ],
      variation: "Admission delayed",
      changed: [
        [0, 1, "Prompt", "Queue a second request."],
        [
          2,
          4,
          "Capacity check",
          "Active requests occupy the available KV budget.",
        ],
        [
          2,
          1,
          "Wait",
          "Leave the prompt waiting while another sequence finishes.",
        ],
        [
          1,
          3,
          "Admit later",
          "Start prefill after space is released. TTFT includes the queue delay.",
        ],
      ],
    },
    experiment: dial(
      "Active sequences",
      "sequences",
      1,
      32,
      4,
      "KV allocation",
      "MiB",
      (n) => n * 64,
      "Each active sequence occupies 64 MiB at this modeled length. Assume equal sequence sizes; exclude weights, activations, fragmentation and allocator overhead.",
      12,
      "at most",
      1024,
      "Explain why admitting by sequence count alone fails when prompt lengths vary.",
    ),
    quiz: [
      "Which interval belongs in time to first token?",
      [
        "Only the final decode step",
        "Queue wait plus processing up to the first emitted token",
        "Only time after the last token",
      ],
      1,
      "TTFT begins when the request arrives and ends when the first token reaches the measurement point.",
    ],
    challenge:
      "Budget a batch under a 1 GiB KV limit and defend your policy for long prompts.",
    takeaway:
      "Admission, first-token latency and decode throughput need separate measurements.",
    supplement: [
      "PagedAttention · Kwon et al., SOSP 2023",
      "https://arxiv.org/abs/2309.06180",
    ],
    exercise: code(
      "Allocate cache blocks",
      "Given token counts of active sequences and a positive block size in tokens, return the total allocated blocks. Round up separately per sequence.",
      "blocks(lengths, block_size)",
      "return sum((n + block_size - 1) // block_size for n in lengths)",
      [
        ["blocks([1,17],16)", "3"],
        ["blocks([16,16,0],16)", "2"],
      ],
      "Each sequence owns its final partial block in this model.",
    ),
  }),
];
