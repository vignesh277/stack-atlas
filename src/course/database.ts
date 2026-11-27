import { lesson, dial, code } from "./unit.ts";
export const database = [
  lesson({
    slug: "btree-pages",
    title: "B-tree indexes and page splits",
    overview:
      "A B+ tree narrows a lookup by comparing the search key with separators. Each internal page chooses one child; each leaf holds ordered entries. A range scan can continue across adjacent leaves.",
    why: "Scanning every page to find one product grows expensive. A wide tree reduces the number of dependent page reads while preserving key order.",
    goals: [
      "Route a key through separator pages",
      "Explain how splitting a leaf changes its parent",
    ],
    terms: ["Separator", "Fanout", "Leaf split"],
    internal:
      "Suppose a root separates keys below 50 from keys at or above 50. Key 73 follows the right pointer. A full leaf receiving another entry splits into two pages; a separator for the new right page is inserted into the parent. A parent can split recursively. All leaves remain at the same depth.",
    production:
      "Inspect cache hit rates and page occupancy alongside logical reads. Wide keys reduce fanout. Index maintenance, concurrent page latching and WAL traffic add write costs.",
    failure:
      "A crash between changing a leaf and installing its parent pointer could leave an inconsistent structure. An engine uses its own atomicity and recovery protocol to make structural updates recoverable.",
    tradeoff:
      "An ordered tree supports point reads and ranges. Updating scattered pages can amplify random I/O; buffered log-structured writes offer a different trade-off.",
    mechanism: {
      actors: ["Lookup", "Root page", "Right leaf", "New leaf"],
      normal: [
        [0, 1, "Search 73", "Compare 73 with separator 50."],
        [1, 2, "Page pointer", "Choose right child for keys at or above 50."],
        [2, 2, "Leaf search", "Locate 73 between 62 and 81."],
        [2, 0, "Record", "Return the matching entry."],
      ],
      variation: "Insert into a full leaf",
      changed: [
        [0, 1, "Insert 76", "Choose the child containing [62,73,81]."],
        [
          1,
          2,
          "Page pointer",
          "Leaf capacity is three, so four entries would overflow.",
        ],
        [2, 3, "Split", "Keep [62,73] on left and move [76,81] right."],
        [
          3,
          1,
          "Install separator",
          "Add 76 and a pointer to the new right leaf.",
        ],
        [1, 0, "Complete", "A future search for 76 follows the new pointer."],
      ],
    },
    experiment: dial(
      "Internal fanout",
      "children",
      2,
      100,
      16,
      "Cold lookup depth",
      "pages",
      (x) => 1 + Math.ceil(Math.log(4096) / Math.log(x) - 1e-12),
      "There are 4,096 leaf pages. Ideal dense internal levels have fanout F. Read one leaf plus ceil(log_F(4096)) internal pages. Every page is cold.",
      8,
      "at most",
      4,
      "Explain how larger keys or partially full pages affect your estimate.",
    ),
    quiz: [
      "Which operation can increase the height of a B+ tree?",
      [
        "A cache miss",
        "Splitting an overflowing root",
        "Deleting a cached key",
      ],
      1,
      "A root split creates a new root above the previous level. A leaf split usually stays within the existing height.",
    ],
    challenge:
      "Choose a fanout for a four-page lookup budget and defend the occupancy assumption.",
    takeaway:
      "Fanout, page occupancy and cache residency determine the cost of a tree lookup.",
    exercise: code(
      "Select a child pointer",
      "Given sorted separators, return the child index. Equality goes to the right child.",
      "child(separators, key)",
      "return sum(key >= boundary for boundary in separators)",
      [
        ["child([50,76],49)", "0"],
        ["child([50,76],76)", "2"],
      ],
      "Count the separators no greater than the key.",
    ),
  }),
  lesson({
    slug: "lsm-compaction",
    title: "LSM trees, sorted runs, and compaction",
    overview:
      "A log-structured engine accumulates changes in memory and flushes them as sorted, immutable files. A read may need to reconcile several versions of one key.",
    why: "Batching writes into sequential files avoids updating many scattered disk pages for every small change.",
    goals: [
      "Trace a write through the log and memtable",
      "Distinguish deletion markers from absent keys",
    ],
    terms: ["Memtable", "SSTable", "Tombstone"],
    internal:
      "A write is logged for recovery and placed in the memtable. A flush sorts or walks in-memory keys in order and publishes an immutable run. Overlapping runs can contain older values. Reads select the newest visible version, including tombstones; compaction merges entries while respecting active snapshots and older files.",
    production:
      "Measure read amplification, write amplification and compaction backlog. Filters and indexes reduce unnecessary file reads. Reserve disk space and I/O capacity for rewrites.",
    failure:
      "Dropping a tombstone while an older run still contains the value can resurrect deleted data. Compaction may discard it only when the engine can prove older versions are irrelevant to all required reads.",
    tradeoff:
      "Frequent compaction reduces read work but increases write traffic. Allowing more runs saves rewrite work now and makes future reads more expensive.",
    mechanism: {
      actors: ["Writer", "WAL", "Memtable", "Sorted runs"],
      normal: [
        [0, 1, "Append", "Log key P with value 20 and sequence 8."],
        [1, 2, "Apply", "Install the newest version in memory."],
        [2, 3, "Flush", "Publish a sorted run containing P at sequence 8."],
        [
          3,
          3,
          "Merge",
          "Compare with P at sequence 3 in an older run. Keep the visible newest value.",
        ],
      ],
      variation: "Delete with an older value present",
      changed: [
        [0, 1, "Append delete", "Record a tombstone at sequence 9."],
        [1, 2, "Apply", "Readers now see the deletion."],
        [2, 3, "Flush", "The new run carries the tombstone."],
        [
          3,
          3,
          "Read",
          "Stop on the newest tombstone; do not return the older price.",
        ],
      ],
    },
    experiment: dial(
      "Overlapping runs",
      "runs",
      1,
      15,
      4,
      "Worst-case disk probes",
      "probes",
      (x) => x,
      "One probe per candidate run for an absent key. Ignore filters, cached pages and memtable cost.",
      7,
      "at most",
      4,
      "Explain the write traffic and temporary space required to keep the run count low.",
    ),
    quiz: [
      "Why retain a tombstone after flushing it?",
      [
        "It stores the whole deleted value",
        "It prevents compaction forever",
        "An older run may still contain the deleted value",
      ],
      2,
      "Until the engine can safely remove every relevant older version, the marker suppresses it.",
    ],
    challenge:
      "Set a read-amplification budget and explain how you would observe compaction falling behind.",
    takeaway:
      "Immutable writes shift reconciliation work to readers and background compaction.",
    exercise: code(
      "Read the newest visible record",
      "Runs are newest first. None is a tombstone. Return the first stored value, including a tombstone, or None if missing.",
      "lookup(runs, key)",
      "for run in runs:\n    if key in run:\n        return run[key]\nreturn None",
      [
        ['lookup([{"p": None},{"p": 7}], "p")', "None"],
        ['lookup([{},{"p": 0}], "p")', "0"],
      ],
      "Dictionary membership distinguishes a tombstone from absence.",
    ),
  }),
  lesson({
    slug: "wal-recovery",
    title: "Write-ahead logging and crash recovery",
    overview:
      "A durable log lets a database acknowledge committed work without forcing every modified table page to disk immediately. After a crash, recovery can reconstruct changes missing from those pages.",
    why: "Flushing scattered data pages on each transaction wastes I/O. Buffered pages improve throughput but can disappear during a crash.",
    goals: [
      "Order log durability before a dependent page flush",
      "Trace replay from a checkpoint",
    ],
    terms: ["WAL", "Checkpoint", "LSN"],
    internal:
      "The log assigns positions to changes. Before a dirty page reaches persistent storage, its recovery information must already be durable. In a synchronous commit configuration the commit record is durable before acknowledgement. A checkpoint bounds the work needed at restart. Recovery details, including treatment of uncommitted changes, depend on the engine.",
    production:
      "Monitor log flush latency, checkpoint duration, available space and recovery time. Group commit shares a flush across multiple commits. Keep independent backups for media loss.",
    failure:
      "An acknowledged transaction may be absent from a stale table page after a process crash. Replay restores it if the durable log survives. Losing the only log and data disk requires a different recovery mechanism.",
    tradeoff:
      "Frequent checkpoints reduce replay distance but increase background write pressure. Asynchronous acknowledgement can reduce latency and weaken the durability promise.",
    mechanism: {
      actors: ["Transaction", "Log device", "Buffer page", "Recovery"],
      normal: [
        [0, 1, "Append", "Record the update and commit for price 12."],
        [
          1,
          0,
          "Durable flush",
          "Acknowledge only after the commit record is durable.",
        ],
        [
          0,
          2,
          "Dirty page",
          "The current price is buffered; the on-disk page may still say 10.",
        ],
        [2, 2, "Later flush", "Persist the newer page with its log position."],
      ],
      variation: "Crash before data-page flush",
      changed: [
        [
          0,
          1,
          "Commit",
          "The log is durable; the old disk page still says 10.",
        ],
        [
          3,
          1,
          "Restart",
          "Scan relevant durable records after the checkpoint.",
        ],
        [1, 3, "Redo", "The update has a newer position than the disk page."],
        [
          3,
          2,
          "Restore",
          "Apply the committed price 12 before serving the recovered state.",
        ],
      ],
    },
    experiment: dial(
      "Replay backlog",
      "MiB",
      1,
      800,
      300,
      "Recovery scan time",
      "s",
      (x) => x / 50,
      "Sequential redo at 50 MiB/s. Ignore startup, random page I/O and concurrent activity.",
      350,
      "at most",
      6,
      "Explain how moving the checkpoint changes steady-state work and restart work.",
    ),
    quiz: [
      "Which state can exist after a successful synchronous commit?",
      [
        "Durable commit record with an older data page",
        "A missing durable commit record by design",
        "Every index page must already be on disk",
      ],
      0,
      "Durable recovery information allows committed data pages to be flushed later.",
    ],
    challenge:
      "Choose a checkpoint backlog consistent with a six-second replay budget.",
    takeaway: "A durable commit and a persisted data page are separate events.",
    exercise: code(
      "Replay committed page records",
      "Each record is (LSN, committed value) for one page, in increasing order. Apply records newer than the page LSN and return the final value.",
      "redo(page_lsn, value, records)",
      "for lsn, update in records:\n    if lsn > page_lsn:\n        value = update\nreturn value",
      [
        ["redo(4,10,[(3,5),(6,12)])", "12"],
        ["redo(7,0,[(6,12)])", "0"],
      ],
      "This exercise supplies only already-committed updates.",
    ),
  }),
  lesson({
    slug: "replication-log",
    title: "From primary commit to replica visibility",
    overview:
      "A seller changes the price from 10 to 12. Follow the update through local commit, log transmission, durable receipt, replay, and the reader snapshot. Each is a distinct milestone.",
    why: "A green replication connection does not guarantee that a newly acknowledged price can already be read from the replica.",
    goals: [
      "Distinguish receive position from replay position",
      "Enforce a minimum version after a write",
    ],
    terms: ["Commit LSN", "Replay position", "Read-your-writes"],
    internal:
      "The primary locally commits the update at position 41. In asynchronous replication it can reply before any replica has received the change. A replica may have persisted log bytes through 41 while its applied state remains at 40. A new read snapshot can see the new price only once replay has made that committed transaction visible.",
    production:
      "Monitor transmit, flush and replay positions separately. Carry a required position with a read-after-write request, wait within a deadline or route to an eligible primary. Long-lived reader snapshots can still show an old version after replay.",
    failure:
      "Promotion while the latest acknowledged update exists only on the failed primary can lose that update. A replica that merely receives bytes cannot serve the change until it applies them.",
    tradeoff:
      "Waiting for replica application improves immediate visibility but adds delay. Primary reads reduce staleness while concentrating load.",
    mechanism: {
      actors: [
        "Seller",
        "Primary",
        "Primary WAL",
        "Replica WAL",
        "Replica view",
        "Shopper",
      ],
      normal: [
        [
          0,
          1,
          "UPDATE",
          "Set price to 12. Previous price is 10 at position 40.",
        ],
        [
          1,
          2,
          "Commit",
          "Append the update and commit at position 41; flush locally.",
        ],
        [1, 0, "ACK", "Return success under asynchronous replication."],
        [
          2,
          3,
          "Log stream",
          "Deliver and persist log bytes through position 41.",
        ],
        [3, 4, "Replay", "Apply transaction 41; a new snapshot can see 12."],
        [5, 4, "SELECT", "Open a new read snapshot."],
        [4, 5, "Result", "Return price 12 at applied position 41."],
      ],
      variation: "Read between receipt and replay",
      changed: [
        [0, 1, "UPDATE", "Set price to 12."],
        [1, 2, "Commit", "Persist transaction 41."],
        [1, 0, "ACK", "Acknowledge the local commit."],
        [2, 3, "Log stream", "Replica receives log position 41."],
        [5, 4, "SELECT", "Read while the applied position remains 40."],
        [
          4,
          5,
          "Result",
          "Return price 10. Received bytes alone are invisible.",
        ],
        [3, 4, "Replay", "Apply position 41 for subsequent fresh reads."],
      ],
    },
    experiment: dial(
      "Pending replay",
      "MiB",
      0,
      100,
      24,
      "Catch-up time",
      "s",
      (x) => x / 8,
      "Replay throughput is 12 MiB/s while 4 MiB/s of new log arrives. Net drain is 8 MiB/s.",
      40,
      "at most",
      4,
      "Explain what happens if incoming log grows to match the replay throughput.",
    ),
    quiz: [
      "Received LSN is 41 and replay LSN is 40. Can a fresh replica snapshot see the update at 41?",
      [
        "Always",
        "Only after the client reconnects",
        "Only after the transaction is applied",
      ],
      2,
      "Receiving or flushing log bytes and making a committed value visible are distinct events.",
    ],
    challenge:
      "Set a backlog alert for a read-after-write workload and choose a fallback for a client whose required version is missing.",
    takeaway:
      "Tie freshness guarantees to applied state and the reader snapshot.",
    exercise: code(
      "Choose a read target",
      'A client needs at least required LSN. Return the first eligible replica name in order, or "primary" if none qualify.',
      "read_target(required, replicas)",
      'for name, applied in replicas:\n    if applied >= required:\n        return name\nreturn "primary"',
      [
        ['read_target(41,[("A",40),("B",41)])', '"B"'],
        ['read_target(42,[("A",41)])', '"primary"'],
      ],
      "Compare applied positions, not received positions.",
    ),
  }),
];
