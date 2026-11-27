import { lesson, dial, code } from "./unit.ts";

export const orderData = [
  lesson({
    slug: "order-data-model",
    title: "Model the order as it was sold",
    overview:
      "A customer buys two mugs at 900 cents each. A week later the catalog lists them at 1,100 cents. Design an order model that can show both today’s listing and the receipt the customer actually received.",
    why: "Two fields can have the same value at checkout and mean different things afterward. Updating every copy of the current price would corrupt the historical amount charged.",
    goals: [
      "Identify which facts belong to the sale and which belong to the current catalog",
      "Compare references with embedding for an order-detail read",
    ],
    terms: ["Normalization", "Snapshot value", "Order line"],
    internal:
      "Assign stable IDs to orders and products. An order line references its product and records quantity, currency, and unit price at purchase. A current product description can be joined when the page needs it. If a receipt must preserve the description too, capture that description at sale time. These ownership decisions apply in both relational and document databases.",
    production:
      "Write order lines and their agreed prices under the checkout consistency policy. Store monetary amounts with explicit units and currency. Test that renaming, repricing, or retiring a product leaves historical totals reproducible.",
    failure:
      "If a receipt recomputes its total from the live catalog, the same order changes from 1,800 to 2,200 cents after repricing. No database row has to be corrupt for the business result to be wrong.",
    tradeoff:
      "Embedding a small, bounded line list makes a whole-order read convenient. Separately indexed line rows support queries across orders. Copying current mutable metadata introduces refresh work; retaining a historical fact gives that field its own lifecycle.",
    mechanism: {
      actors: ["Checkout", "Catalog", "Order lines", "Receipt"],
      normal: [
        [0, 1, "Quote", "Get the agreed price: 900 cents per mug."],
        [
          0,
          2,
          "Insert",
          "Save SKU M, quantity 2, unit price 900 and currency.",
        ],
        [1, 1, "Reprice", "Current catalog price changes to 1,100 cents."],
        [
          3,
          2,
          "Read sale",
          "Read the saved line. The receipt total remains 1,800 cents.",
        ],
      ],
      variation: "Receipt uses a live price",
      changed: [
        [
          0,
          2,
          "Insert",
          "Save the SKU and quantity but omit the agreed price.",
        ],
        [1, 1, "Reprice", "The catalog now charges 1,100 cents."],
        [
          3,
          1,
          "Join",
          "Look up the current price and incorrectly print a 2,200-cent receipt.",
        ],
      ],
    },
    experiment: dial(
      "Copied current descriptions",
      "copies",
      1,
      100,
      10,
      "Refresh writes per rename",
      "writes",
      (x) => x,
      "A mutable description is duplicated in this many materialized views. One rename refreshes every copy once. Exclude retries and the source write.",
      25,
      "at most",
      12,
      "Identify which fields should retain the original sale value and which copies actually require refresh.",
    ),
    quiz: [
      "Which field is authoritative for the subtotal on the original receipt?",
      [
        "The latest product price",
        "The unit price agreed for that order line",
        "The current price in the cache",
      ],
      1,
      "The subtotal belongs to the historical sale. The product ID still links to the current listing.",
    ],
    challenge:
      "Design the receipt and product-detail reads for a catalog where an item can be renamed or deleted. State the owner and update rule for each repeated field.",
    takeaway:
      "Use the meaning and lifetime of a fact to decide whether to reference it or capture it.",
    exercise: code(
      "Reconstruct a historical subtotal",
      "Return the subtotal in cents from (sku, quantity, sale_price_cents) lines, all in one currency. The current catalog is supplied for other page details.",
      "receipt(lines, catalog)",
      "return sum(quantity * price for _, quantity, price in lines)",
      [
        ['receipt([("M",2,900)], {"M":1100})', "1800"],
        ['receipt([("retired",3,25)], {})', "75"],
        ["receipt([], {})", "0"],
      ],
      "A retired SKU still has its sale price recorded.",
    ),
  }),
  lesson({
    slug: "atomic-checkout",
    title: "Commit an order and its reservation together",
    overview:
      "Checkout promises that a confirmed order has a stock reservation. Both records live in one transactional database. Follow the operation through a successful commit, then interrupt it after the first write.",
    why: "A sequence of individually durable writes can leave a confirmed order with no stock, or inventory tied up by an order that nobody can find.",
    goals: [
      "Choose a transaction boundary from a business invariant",
      "Distinguish an aborted transaction from a lost commit reply",
    ],
    terms: ["Atomicity", "Commit acknowledgement", "Idempotency key"],
    internal:
      "Begin a transaction, conditionally decrement available stock, and insert the order with a unique checkout key. If any condition fails, roll back the entire operation. Commit makes the changes durable according to the configured durability policy. Under read committed isolation, other sessions cannot observe the intermediate uncommitted writes.",
    production:
      "Check the affected row count for the stock update and resolve duplicate checkout keys using the original request details. An external payment provider is outside this local database transaction and needs its own coordination and reconciliation.",
    failure:
      "A connection loss before commit can abort an open transaction. A lost reply after commit leaves the client unsure of the outcome. Retrying with a new key can create a second sale. Recover the outcome using the original key.",
    tradeoff:
      "One transaction makes the local invariant easier to enforce. Holding locks while calling an external service increases contention and still cannot roll back a completed external payment.",
    mechanism: {
      actors: ["Client", "Checkout", "Database"],
      normal: [
        [0, 1, "Submit", "Send checkout key K and a request for one unit."],
        [
          1,
          2,
          "Transaction",
          "Reserve one unit conditionally and insert order K.",
        ],
        [1, 2, "Commit", "Make the reservation and order visible together."],
        [1, 0, "Confirm", "Return the committed order identifier."],
      ],
      variation: "Commit reply lost",
      changed: [
        [1, 2, "Commit", "Both writes commit."],
        [
          0,
          1,
          "Retry K",
          "The client never saw the response and resends the same request.",
        ],
        [
          1,
          2,
          "Lookup",
          "Find the committed order for K and verify the request matches.",
        ],
        [1, 0, "Confirm", "Return that order without reserving another unit."],
      ],
    },
    experiment: dial(
      "Lock hold time",
      "ms",
      1,
      100,
      10,
      "Serialized checkout ceiling",
      "orders/s",
      (x) => 1000 / x,
      "All checkouts contend for one hot stock row. One transaction holds its lock at a time. Ignore all other overhead.",
      25,
      "at least",
      50,
      "Explain why an external network call inside this transaction threatens the throughput target.",
    ),
    quiz: [
      "A client times out waiting for commit. What evidence settles whether this checkout succeeded?",
      [
        "The timeout duration",
        "The number of retry attempts",
        "The committed state for the same checkout key at an authoritative reader",
      ],
      2,
      "A missing acknowledgement does not determine commit status. Resolve the stable operation identity against durable state.",
    ],
    challenge:
      "Design a retry path for a successful transaction whose reply was lost. Include how to handle a repeated key with a different basket.",
    takeaway:
      "Define a local atomic unit and a separate way to recover an uncertain client-visible outcome.",
    exercise: code(
      "Reserve once per checkout",
      "Use a set of committed keys. Return (remaining_stock,status) for a one-unit checkout. A repeated key returns existing even if stock is zero. Treat one function call as atomic.",
      "checkout(stock, committed, key)",
      'if key in committed:\n    return stock, "existing"\nif stock < 1:\n    return stock, "sold out"\ncommitted.add(key)\nreturn stock - 1, "created"',
      [
        ['checkout(0, {"k"}, "k")', '(0,"existing")'],
        ['checkout(0, set(), "new")', '(0,"sold out")'],
        ['checkout(2, set(), "new")', '(1,"created")'],
      ],
      "Resolve the original key before checking current availability.",
    ),
  }),
  lesson({
    slug: "lost-update",
    title: "Prevent a lost inventory update",
    overview:
      "There are two units left. Two shoppers each reserve one. Both read the value 2, both calculate 1, and both write 1. The service has accepted two reservations while its inventory counter has moved only once.",
    why: "Protecting individual writes from torn data does not make an application’s separate read, calculation and write operate as one indivisible action.",
    goals: [
      "Construct an interleaving that loses an update",
      "Use a version check to reject a stale decision",
    ],
    terms: ["Read–modify–write", "Compare-and-set", "Optimistic concurrency"],
    internal:
      "A caller reads stock together with a version. An atomic conditional write matches both product ID and expected version, checks that enough stock remains, updates the count, and advances the version. If the predicate fails, the caller rereads and recomputes the reservation. For a simple decrement the database can also perform a conditional arithmetic update directly.",
    production:
      "Treat zero affected rows as a rejected attempt. Bound retries under contention. Couple an accepted reservation record with its stock change and track a stable operation ID for ambiguous client retries.",
    failure:
      "Retrying the stale absolute assignment without rereading repeats the same mistake. If request A is retried after it already succeeded, a version check alone does not deduplicate that business operation.",
    tradeoff:
      "Optimistic checks avoid holding a lock while the caller thinks, but conflicts waste work. A hot counter may favor short atomic arithmetic updates or explicit serialization.",
    mechanism: {
      actors: ["Shopper A", "Stock row", "Shopper B"],
      normal: [
        [0, 1, "Read", "A sees 2 units at version 0."],
        [2, 1, "Read", "B also sees 2 at version 0."],
        [0, 1, "CAS v0", "A stores 1 unit and advances to version 1."],
        [2, 1, "CAS v0", "B matches no row. Its reservation is not accepted."],
        [
          2,
          1,
          "Retry",
          "B reads 1 at version 1, then stores 0 with a successful version check.",
        ],
      ],
      variation: "Blind absolute writes",
      changed: [
        [0, 1, "Read", "A reads 2."],
        [2, 1, "Read", "B reads 2 before A writes."],
        [0, 1, "SET 1", "A reserves one unit."],
        [2, 1, "SET 1", "B also reports success. One decrement is lost."],
      ],
    },
    experiment: dial(
      "Writers sharing one version",
      "writers",
      1,
      30,
      4,
      "Rejected first attempts",
      "attempts",
      (x) => x - 1,
      "All writers read one initial version and submit one atomic conditional update. Stock suffices, one update wins, and the version changes. No retries in this round.",
      8,
      "at most",
      3,
      "Explain when backoff helps and why it cannot substitute for the comparison.",
    ),
    quiz: [
      "After a stale version rejects a write, what must a retry do?",
      [
        "Only change the expected version",
        "Reread and recheck the stock requirement",
        "Report the rejected attempt as a reservation",
      ],
      1,
      "The business decision depended on old stock. Recompute it against a fresh count.",
    ],
    challenge:
      "Interleave two reservations in the workbench. Defend a design where accepted reservations plus remaining units always equal opening stock.",
    takeaway: "Guard the write with the evidence used to make its decision.",
    exercise: code(
      "Apply a conditional decrement",
      "Return (stock,version,accepted). A one-unit reservation succeeds only if the version matches and stock is positive.",
      "reserve(stock, version, expected)",
      "if version != expected or stock <= 0:\n    return stock, version, False\nreturn stock - 1, version + 1, True",
      [
        ["reserve(2,0,0)", "(1,1,True)"],
        ["reserve(1,1,0)", "(1,1,False)"],
        ["reserve(0,2,2)", "(0,2,False)"],
      ],
      "On rejection, preserve both stored fields.",
    ),
  }),
  lesson({
    slug: "snapshot-reads",
    title: "Read a consistent snapshot during a transfer",
    overview:
      "A report adds the balances of two stock bins. While the report runs, a transfer moves three units from A to B in a single transaction. A report that mixes moments in time can invent or lose stock.",
    why: "A report can see only committed data in every statement and still return a total that never existed.",
    goals: [
      "Demonstrate read skew with two statement snapshots",
      "Explain why a long-lived reader retains old versions",
    ],
    terms: ["Read skew", "MVCC", "Snapshot isolation"],
    internal:
      "Initially A=8 and B=2. The report reads A=8. A transfer commits A=5 and B=5. With a fresh committed view per statement the report may next read B=5 and report 13. A transaction-wide snapshot established before the transfer continues to see B=2, giving the original total of 10. In the simplified MVCC model the system keeps versions needed by active readers.",
    production:
      "Use a read mode with the required snapshot semantics. Keep long reports bounded and monitor version retention. A snapshot from one database does not automatically coordinate independent services or shards.",
    failure:
      "Restarting a paginated report in a new transaction changes its snapshot. If data can change between pages, a stable cursor or exported snapshot policy may be needed.",
    tradeoff:
      "A stable snapshot improves report consistency while potentially delaying cleanup of old versions. A fresh view per statement can observe newer commits during an interactive session.",
    mechanism: {
      actors: ["Report", "Bin A", "Transfer", "Bin B"],
      normal: [
        [0, 1, "Snapshot read", "Report sees A=8 at the original snapshot."],
        [2, 1, "Stage debit", "Stage A=5."],
        [2, 3, "Commit transfer", "Publish A=5 and B=5 together."],
        [0, 3, "Same snapshot", "Read the older visible B=2. Report 10 total."],
      ],
      variation: "Fresh view for each statement",
      changed: [
        [0, 1, "Read", "Read the previously committed A=8."],
        [2, 3, "Commit", "Atomically move three units to B."],
        [
          0,
          3,
          "New statement",
          "Read the newly committed B=5. The mixed report totals 13.",
        ],
      ],
    },
    experiment: dial(
      "Oldest active snapshot",
      "s",
      0,
      120,
      20,
      "Retained history",
      "MiB",
      (x) => x * 2,
      "Changes generate 2 MiB/s of old versions, all needed until this reader releases its snapshot. Exclude metadata and other readers.",
      35,
      "at most",
      80,
      "Explain how chunking a report across independent snapshots changes its consistency.",
    ),
    quiz: [
      "Why can a read-committed report total 13 when only 10 units exist?",
      [
        "An uncommitted value was required",
        "The transfer changed the sum",
        "Two reads can observe different committed moments",
      ],
      2,
      "Each observation may be valid individually. Their combination can cross the commit boundary.",
    ],
    challenge:
      "Choose a report strategy under a history-retention limit. Explain what a reader must preserve when fetching a later page.",
    takeaway:
      "Choose a visibility boundary that covers the whole question being asked.",
    exercise: code(
      "Select the visible committed version",
      "Given sorted (commit_number,value) pairs and a snapshot cutoff, return the newest value committed at or before the cutoff, or None.",
      "visible(history, cutoff)",
      "for commit, value in reversed(history):\n    if commit <= cutoff:\n        return value\nreturn None",
      [
        ["visible([(2,8),(5,5)],4)", "8"],
        ["visible([(2,8),(5,5)],5)", "5"],
        ["visible([(2,8)],1)", "None"],
      ],
      "A version committed after the cutoff is invisible to this reader.",
    ),
  }),
  lesson({
    slug: "write-skew",
    title: "Protect a rule that spans two rows",
    overview:
      "Two service regions can each suspend checkout for maintenance, provided at least one region stays online. Both operators check the same healthy snapshot, then update different region rows.",
    why: "A transaction-wide snapshot can make every read internally consistent while allowing concurrent decisions that break a shared invariant.",
    goals: [
      "Distinguish a conflicting row write from a conflicting business decision",
      "Identify a transaction retry boundary",
    ],
    terms: ["Write skew", "Invariant", "Serializable execution"],
    internal:
      "Both transactions see two online regions. A suspends East and B suspends West. Their write sets are disjoint, so snapshot isolation with same-row conflict detection can allow both commits. No serial order could accept both decisions after rechecking the rule. One repair is to lock a shared guard row before checking current availability. Another is serializable processing with a retry of the entire decision after a serialization failure.",
    production:
      "Make every writer use the same guard protocol, including maintenance scripts. Keep transactions short and reread the predicate after obtaining the guard under a visibility policy that sees prior commits.",
    failure:
      "Protecting only the region being disabled still gives A and B different locks. Retrying only the final update after an abort skips the check that justified it.",
    tradeoff:
      "A shared guard is easy to explain but serializes operations that use it. A database can detect dangerous dependencies more selectively at the cost of tracking them and aborting some work.",
    mechanism: {
      actors: [
        "East operator",
        "Availability guard",
        "Region rows",
        "West operator",
      ],
      normal: [
        [0, 1, "Acquire", "East operator obtains the shared guard."],
        [
          0,
          2,
          "Check then commit",
          "Two online; disable East and release the guard on commit.",
        ],
        [3, 1, "Acquire", "West obtains the same guard after East commits."],
        [
          3,
          2,
          "Read current",
          "Only West remains online; decline the second suspension.",
        ],
      ],
      variation: "Disjoint writes under snapshot isolation",
      changed: [
        [
          0,
          2,
          "Snapshot",
          "Both regions are online. East decides it can stop.",
        ],
        [3, 2, "Snapshot", "West makes the same decision before East commits."],
        [0, 2, "Write East", "Commit East offline."],
        [
          3,
          2,
          "Write West",
          "Commit a different row. The fleet now has zero online regions.",
        ],
      ],
    },
    experiment: dial(
      "Guard hold time",
      "ms",
      1,
      80,
      10,
      "Serialized decisions",
      "decisions/s",
      (x) => 1000 / x,
      "Every successful or rejected decision holds the same exclusive guard for the selected duration. Assume continuous demand and no other costs.",
      40,
      "at least",
      40,
      "Explain when splitting the guard is safe and which invariant would have to be local to each partition.",
    ),
    quiz: [
      "Why does a version check on each operator’s own row miss this anomaly?",
      [
        "The two writes target different rows",
        "Versions never change",
        "Snapshot reads always take exclusive locks",
      ],
      0,
      "The conflict lies in the shared predicate read by both transactions. Neither changes the row the other plans to write.",
    ],
    challenge:
      "Design a protocol for a third region joining the fleet. State who must follow the guard and which steps must repeat on a retry.",
    takeaway:
      "Protect the predicate that authorizes a change, including dependencies outside the row being written.",
    exercise: code(
      "Recheck the maintenance invariant",
      "Under the shared guard, online is a set of currently available regions. Return whether target may be suspended while preserving at least one online region.",
      "may_suspend(online, target)",
      "return target in online and len(online) >= 2",
      [
        ['may_suspend({"east","west"},"east")', "True"],
        ['may_suspend({"west"},"west")', "False"],
        ['may_suspend({"east","west"},"north")', "False"],
      ],
      "Evaluate membership and the remaining count against the current guarded state.",
    ),
  }),
  lesson({
    slug: "record-evolution",
    title: "Evolve a record across a rolling deployment",
    overview:
      "An order event gains a delivery mode. Old events remain in the log, old consumers still run, and the new producer cannot switch every machine at once. Test both directions of the change.",
    why: "A schema edit in one repository cannot update already deployed code or rewrite all retained events. Compatibility is a relationship between a particular writer and reader.",
    goals: [
      "Check old-writer/new-reader and new-writer/old-reader pairs",
      "Choose a default that preserves the old business meaning",
    ],
    terms: [
      "Backward compatibility",
      "Forward compatibility",
      "Field identifier",
    ],
    internal:
      "In this example JSON readers ignore unknown fields. Old orders were always delivery orders, so a new reader defaults an absent mode to delivery. An old reader can parse a new pickup event while silently treating it as delivery. That pair is syntactically compatible but semantically unsafe. Delay enabling pickup until every consumer that acts on the mode is ready. In tagged encodings, keep a field’s numeric identity stable and reserve retired identifiers.",
    production:
      "Test retained historical fixtures and mixed-version readers and writers. Deploy tolerant readers, roll out new writers with old semantics first, then enable the feature. Include rollback and replay consumers in the compatibility matrix.",
    failure:
      "Giving a missing historical mode the default pickup silently redirects old orders. Reusing a retired numeric field tag may let old software decode new data with the wrong meaning.",
    tradeoff:
      "An additive field can minimize coordination while defaults remain semantically valid. Incompatible business behavior may require explicit capability gating or a separately versioned event.",
    mechanism: {
      actors: ["Writer", "Event log", "New reader", "Old reader"],
      normal: [
        [
          0,
          1,
          "Old record",
          "Persist order 7 with no mode; historically it meant delivery.",
        ],
        [1, 2, "Replay", "New reader handles the missing field as delivery."],
        [
          0,
          1,
          "Add field",
          "Writer emits explicit delivery during the mixed deployment.",
        ],
        [
          1,
          3,
          "Read",
          "Old reader ignores the unknown field and performs the same business action.",
        ],
      ],
      variation: "Enable pickup too early",
      changed: [
        [0, 1, "New value", "Persist order 8 with mode pickup."],
        [1, 3, "Read", "An old consumer ignores mode and assumes delivery."],
        [
          3,
          3,
          "Wrong effect",
          "It schedules a courier even though parsing succeeded.",
        ],
      ],
    },
    experiment: dial(
      "Legacy consumer traffic",
      "%",
      0,
      100,
      20,
      "Incorrect pickup actions",
      "actions/min",
      (x) => (200 * 0.25 * x) / 100,
      "200 orders/min, 25% pickup, one action-taking consumer per order, uniformly assigned. Every old consumer mishandles pickup.",
      40,
      "at most",
      0,
      "Explain why zero observed errors during a delivery-only canary cannot prove pickup compatibility.",
    ),
    quiz: [
      "Which test exposes a change that parses correctly but performs the wrong action?",
      [
        "Only a JSON syntax check",
        "A mixed-version fixture asserting the business outcome",
        "Only the new writer’s unit tests",
      ],
      1,
      "Exercise each relevant reader/writer pair and assert the side effect or decision, including historical defaults.",
    ],
    challenge:
      "Write a rollout and rollback order for pickup support. Identify when producers may first emit pickup events and how retained events affect rollback.",
    takeaway:
      "A record format is safe to evolve only when the affected readers preserve its meaning.",
    exercise: code(
      "Read a mixed-version order",
      "Return delivery for a missing mode and return either known explicit mode unchanged. For any other value return review.",
      "fulfillment(event)",
      'mode = event.get("mode", "delivery")\nreturn mode if mode in ("delivery", "pickup") else "review"',
      [
        ['fulfillment({"id":7})', '"delivery"'],
        ['fulfillment({"mode":"pickup"})', '"pickup"'],
        ['fulfillment({"mode":"drone"})', '"review"'],
      ],
      "Missing and unrecognized values need different handling.",
    ),
  }),
];
