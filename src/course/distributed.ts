import { lesson, dial, code } from "./unit.ts";
export const distributed = [
  lesson({
    slug: "quorum-reads",
    title: "Quorum reads and overlapping sets",
    overview:
      "With three replicas, acknowledging any two writes and reading any two nodes forces the two response sets to intersect. Explore exactly what this arithmetic guarantees.",
    why: "Waiting for every replica makes a service unavailable whenever one node is slow. Quorums trade acknowledgement latency against overlap and failure tolerance.",
    goals: [
      "Compute the smallest guaranteed intersection",
      "Identify when quorum arithmetic cannot order competing writes",
    ],
    terms: ["Read quorum", "Write quorum", "Version reconciliation"],
    internal:
      "For a fixed set of N distinct replicas, any read set of size R and write set of size W overlap by at least max(0,R+W−N). In the example a single writer has finished and version numbers order its writes. A reader inspects all R responses and picks the newest. Concurrent writes, sloppy quorums or changed replica membership need additional reasoning.",
    production:
      "Track acknowledgement and reconciliation policies explicitly. Repair lagging copies and budget for slow responders. Version comparison must match the intended conflict policy.",
    failure:
      "If two out of three nodes are unreachable, a read quorum of two cannot complete. Silently serving the remaining node changes the advertised guarantee.",
    tradeoff:
      "Increasing R improves guaranteed overlap for fixed W, while increasing read cost and exposure to slow or failed nodes.",
    mechanism: {
      actors: ["Writer", "Node A", "Node B", "Node C", "Reader"],
      normal: [
        [0, 1, "Write v2", "A persists v2."],
        [
          0,
          2,
          "Write v2",
          "B persists v2. Two acknowledgements complete the write.",
        ],
        [4, 2, "Read", "B returns v2."],
        [4, 3, "Read", "C returns its older v1."],
        [4, 4, "Reconcile", "Choose v2 using the single-writer version order."],
      ],
      variation: "Read only one replica",
      changed: [
        [0, 1, "Write v2", "A acknowledges."],
        [0, 2, "Write v2", "B acknowledges. C has v1."],
        [4, 3, "R = 1", "Read only C and receive v1."],
        [4, 4, "Result", "The read set misses the completed write set."],
      ],
    },
    experiment: dial(
      "Read quorum",
      "replicas",
      1,
      5,
      2,
      "Guaranteed overlap",
      "replicas",
      (r) => Math.max(0, r + 3 - 5),
      "Fixed N=5 and W=3 distinct durable acknowledgements. Minimum overlap is max(0, R+W−N). Excludes concurrency and membership changes.",
      4,
      "at least",
      1,
      "Explain how many unreachable replicas your chosen read quorum can tolerate.",
    ),
    quiz: [
      "Does R + W > N alone guarantee linearizable reads with arbitrary concurrent writes?",
      [
        "Yes, even with changing membership",
        "No; overlap alone does not order concurrent versions",
        "Only if every client uses DNS",
      ],
      1,
      "Intersection provides a shared node. The protocol still has to order and reconcile versions safely.",
    ],
    challenge:
      "Select a quorum that intersects every completed write set. Defend its availability during failures.",
    takeaway:
      "A set intersection is one building block of a consistency protocol.",
    exercise: code(
      "Compute guaranteed overlap",
      "Return the minimum intersection size for valid read and write quorum sizes from a fixed N-node set.",
      "overlap(n, r, w)",
      "return max(0, r + w - n)",
      [
        ["overlap(5,3,3)", "1"],
        ["overlap(5,2,3)", "0"],
      ],
      "The union can contain at most N distinct nodes.",
    ),
  }),
  lesson({
    slug: "raft-consensus",
    title: "Raft elections and replicated logs",
    overview:
      "Three nodes must agree on the order of catalog changes even if one stops responding. Raft elects a leader for a numbered term and requires majority replication before it commits a new entry from that term.",
    why: "Two independent primaries could both accept a change at the same position. A replicated log needs a rule that allows progress on one side of a partition and preserves already committed entries.",
    goals: [
      "Trace a majority election and the log freshness check",
      "Compare local append, majority replication and application",
    ],
    terms: ["Term", "RequestVote", "Commit index"],
    internal:
      "A candidate advances its term, votes for itself, and requests votes. Each voter persists at most one vote per term. It checks the candidate’s last log term and index before voting. The leader appends an entry locally, repairs conflicting uncommitted suffixes when replicating, and advances commit after a majority stores a current-term entry. Followers learn the updated commit index on a later message.",
    production:
      "Spread voters across independent failure domains and monitor election churn, persistence latency and follower catch-up. Snapshot installation, safe reads, membership changes and timing are separate protocol concerns.",
    failure:
      "An isolated old leader may append a local entry, but cannot commit it alone. After a majority elects a new leader, the old leader steps down on observing a newer term. Its conflicting uncommitted entries can be replaced.",
    tradeoff:
      "A majority can operate through a minority outage. Adding voters raises replication work and can worsen latency without improving failure tolerance for every added node.",
    mechanism: {
      actors: ["Client", "A", "B", "C"],
      normal: [
        [1, 1, "Timeout", "A starts term 1 and records its self-vote."],
        [
          1,
          2,
          "RequestVote",
          "B grants a vote after checking term and log freshness.",
        ],
        [1, 1, "Leader", "Two votes elect A."],
        [0, 1, "Write", "A records the new entry locally."],
        [
          1,
          2,
          "AppendEntries",
          "B persists the matching log entry and acknowledges.",
        ],
        [1, 0, "Commit", "A commits the current-term entry on a majority."],
        [
          1,
          3,
          "Heartbeat",
          "Replicate the log and advertise the commit index.",
        ],
      ],
      variation: "Old leader isolated",
      changed: [
        [1, 1, "Partition", "A cannot contact B or C."],
        [0, 1, "Write", "A may append but lacks a majority to commit."],
        [
          2,
          3,
          "RequestVote",
          "B requests a vote in a newer term. C grants it.",
        ],
        [2, 3, "AppendEntries", "B replicates a new entry to C."],
        [
          2,
          1,
          "Heal",
          "A observes the newer term and reconciles its uncommitted suffix.",
        ],
      ],
    },
    experiment: dial(
      "Voting nodes",
      "nodes",
      1,
      9,
      3,
      "Tolerable stopped voters",
      "nodes",
      (n) => n - (Math.floor(n / 2) + 1),
      "All remaining nodes communicate and have durable logs. A majority needs floor(N/2)+1 voters.",
      5,
      "at least",
      2,
      "Compare four and five voters. Explain the effect of placing all voters in one zone.",
    ),
    quiz: [
      "What may an isolated leader safely acknowledge as committed?",
      [
        "Every local append",
        "Every write after one timeout",
        "A current-term entry only after majority replication",
      ],
      2,
      "An isolated leader cannot obtain new majority acknowledgements. Election timeouts do not change that requirement.",
    ],
    challenge:
      "Design a voter set tolerating two node failures and explain why a network split changes availability.",
    takeaway:
      "Count durable votes and matched log entries. A node’s local belief that it leads cannot establish a commit.",
    supplement: [
      "Raft paper · leader election, log replication and safety (§5)",
      "https://raft.github.io/raft.pdf",
    ],
    exercise: code(
      "Check candidate log freshness",
      "Each log tip is (last_term,last_index). Return whether the candidate is at least as up to date as the voter. An empty log has tip (0,0).",
      "eligible(candidate, voter)",
      "return candidate >= voter",
      [
        ["eligible((3,2),(2,8))", "True"],
        ["eligible((3,2),(3,3))", "False"],
        ["eligible((0,0),(0,0))", "True"],
      ],
      "Compare the last term first, then the index.",
    ),
  }),
  lesson({
    slug: "message-redelivery",
    title: "Message delivery, retries, and backpressure",
    overview:
      "A price-change event enters a broker so a search index can update later. The producer and consumer progress independently. Watch what happens when processing succeeds but the acknowledgement is lost.",
    why: "A queue can absorb a temporary burst and isolate a downstream outage. It also creates waiting time and uncertainty about whether a delivered message already took effect.",
    goals: [
      "Identify the duplicate-delivery window",
      "Bound backlog with a processing budget",
    ],
    terms: ["Acknowledgement", "Backpressure", "Idempotent consumer"],
    internal:
      "A broker delivers an event and waits for acknowledgement. The worker updates the index and then acknowledges. If it crashes between these actions, redelivery is possible. A stable event ID and an atomic transaction recording that ID alongside the effect can prevent applying it twice. External side effects need their own idempotency protocol.",
    production:
      "Monitor oldest-message age as well as depth. Bound retries, introduce backoff, and route repeatedly failing messages to a dead-letter queue with a reason. Slow or pause admission if consumers cannot catch up.",
    failure:
      "A poison event can endlessly consume worker slots if every failure immediately requeues it. Acknowledging before the effect is durable instead risks silent loss.",
    tradeoff:
      "Additional consumers can drain independent work faster. Per-key ordering, downstream capacity and partition counts constrain effective parallelism.",
    mechanism: {
      actors: ["Producer", "Broker", "Worker", "Index"],
      normal: [
        [0, 1, "Publish", "Enqueue event P42 with a stable event ID."],
        [1, 2, "Deliver", "Lease the event to the worker."],
        [
          2,
          3,
          "Transaction",
          "Persist the index update and processed event ID together.",
        ],
        [2, 1, "ACK", "Remove the completed delivery from pending work."],
      ],
      variation: "Worker dies before acknowledgement",
      changed: [
        [1, 2, "Deliver", "Lease event P42."],
        [2, 3, "Commit", "Effect and deduplication marker are durable."],
        [
          1,
          2,
          "Redeliver",
          "Lease expires without ACK; send the same ID again.",
        ],
        [2, 3, "Check", "The marker already exists. Skip the side effect."],
        [2, 1, "ACK", "Complete the retried delivery."],
      ],
    },
    experiment: dial(
      "Active consumers",
      "workers",
      1,
      10,
      3,
      "Backlog after 10 seconds",
      "messages",
      (n) => Math.max(0, 200 + 10 * (60 - 15 * n)),
      "Start with 200 messages. Arrivals are 60/s and independent consumers each finish 15/s. No retries, skew or startup delay.",
      4,
      "at most",
      50,
      "Explain how retries change effective processing capacity and how ordering can constrain added workers.",
    ),
    quiz: [
      "The worker commits its effect then loses its ACK. What should a redelivery do?",
      [
        "Reapply every effect",
        "Check the durable event ID before applying the effect",
        "Trust that the first commit rolled back",
      ],
      1,
      "The broker cannot infer the outcome from a lost ACK. A durable idempotency record makes the retry safe.",
    ],
    challenge:
      "Choose a worker count to meet a backlog budget and design the poison-message path.",
    takeaway:
      "Decoupling moves overload into waiting work. Bound both waiting time and duplicate effects.",
    exercise: code(
      "Project queue depth",
      "Assume constant integer rates and independent workers. Return remaining messages after seconds, clamping an empty queue at zero.",
      "depth(initial, arrivals, workers, rate, seconds)",
      "return max(0, initial + seconds * (arrivals - workers * rate))",
      [
        ["depth(200,60,5,15,10)", "50"],
        ["depth(2,1,3,5,10)", "0"],
      ],
      "Use net inflow per second.",
    ),
  }),
];
