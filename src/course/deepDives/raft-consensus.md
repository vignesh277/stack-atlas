## The problem in plain words

Imagine a three-person committee keeping the master price ledger for your online shop. When a merchant updates product 42, the committee writes the new price on the next numbered line so `GET /products/42` and checkout agree. If one member steps out, the other two should still approve updates.

Now suppose a phone outage cuts Alice off from Bob and Carol. If Alice approves changes on her copy while Bob and Carol approve different changes on theirs, you get **split-brain**: two conflicting histories at the same ledger line. Checkout charges one price while the storefront displays another, and nobody knows which line is truth once they reconnect.

**Raft** solves this across a small voter group (`A`, `B`, `C`) by agreeing on one ordered log of catalog updates. Only a strict majority can elect a leader and commit new writes, and already committed updates survive crashes and leader changes.

## Key terms

- **Term** — A monotonically increasing integer dividing time into leadership epochs; each term has at most one leader, and seeing a higher term demotes any node to follower.
- **Replicated log** — An ordered list of numbered commands stored durably on disk by every voter so all nodes compute the same catalog state.
- **Quorum (majority)** — More than half of the voting set (`floor(N/2) + 1`), guaranteeing any two majorities share at least one voter.
- **RequestVote** — The election RPC a candidate sends to peers; voters persist at most one vote per term and reject candidates with staler logs.
- **AppendEntries** — The RPC a leader sends to replicate entries and repair diverging suffixes; empty calls act as heartbeats and distribute the commit index.
- **Commit index** — The highest log index safely agreed upon; committed entries are applied to the state machine and never rolled back.

## How it works, step by step

Every Raft node acts as a **follower**, **candidate**, or **leader**. Raft breaks consensus into electing one leader per term and replicating an identical log to a majority.

### 1. Leader election and log freshness

A leader sends periodic `AppendEntries` heartbeats to followers. Followers use randomized election timers (typically 150 ms to 300 ms) so they rarely compete simultaneously.

1. When a follower's timer expires, it increments `currentTerm`, becomes a candidate, votes for itself, and broadcasts `RequestVote`.
2. A peer votes yes only if it has not voted in that term and the candidate's log is at least as up to date as its own.
3. The peer persists `currentTerm` and `votedFor` before replying, preventing double votes across restarts.
4. Gathering `floor(N/2) + 1` votes (including its own) makes the candidate leader and starts heartbeats.

Raft compares log tips as `(last_term, last_index)`, with `(0, 0)` for an empty log: higher `last_term` wins, and equal terms compare `last_index`. You implement this as `eligible(candidate, voter)` in the Python exercise at the end. Because committed entries live on a majority and winning candidates need a majority, the two sets overlap, guaranteeing every new leader holds all prior commits.

### 2. Replicating writes and repairing conflicts

Clients send catalog writes (such as updating product 42's price) to the leader:

1. **Local append:** The leader appends the command to its durable log tagged with its current term; it is still uncommitted.
2. **Replication and repair:** The leader sends `AppendEntries` carrying the entry plus the preceding entry's index and term (`prevLogIndex`, `prevLogTerm`). Matching followers append and truncate any conflicting uncommitted suffix; mismatching followers reject, and the leader walks backward to find the last matching prefix and overwrite the diverging suffix.
3. **Commit and apply:** Once a majority stores an entry from the leader's **current term**, the leader advances `commitIndex`, applies it to the catalog state machine, and replies to the client. Followers learn the new `commitIndex` on the next `AppendEntries` or heartbeat.

The interactive simulation further down collapses the prefix-search backoff into one "Replicate / heartbeat" click so you can inspect state transitions cleanly.

### 3. Why an isolated leader cannot commit alone

Suppose node `A` leads term 1, then a partition cuts `A` off from `B` and `C`. A client still reaching `A` sends a price update. `A` appends it locally and sends `AppendEntries`, but hears no replies. Holding only 1 of 3 copies (below the majority of 2), `A` cannot advance `commitIndex` or confirm the write, even after election timeouts fire.

Meanwhile, `B` times out, starts term 2, wins `C`'s vote, and commits updates on `{B, C}`. When links heal, `B` sends `AppendEntries` (term 2) to `A`. Seeing term 2 > term 1, `A` steps down to follower, discards its uncommitted entry, and copies `B`'s log.

> A node's local belief that it leads never commits an entry; only durable majority replication does.

### 4. The current-term commit rule (Figure 8)

Replicating an entry to a majority is **not** sufficient if it came from an *older* term. Consider five voters (`S1` to `S5`, majority = 3) in the classic Figure 8 crash sequence:

1. In term 2, leader `S1` appends `X` at index 2, replicates `X` to `S2`, and crashes.
2. In term 3, `S5` wins votes from `S3`, `S4`, and `S5`, appends `Y` at index 2 (term 3), and crashes before replicating it.
3. In term 4, `S1` restarts, wins votes from `S1`, `S2`, and `S3` (since `(2, 2)` beats `(1, 1)`), and replicates its old term-2 entry `X` to `S3`.

Now `X` sits on three of five nodes (`S1`, `S2`, `S3`)—a majority! Yet if `S1` committed `X` now and crashed, `S5` could win term 5 with votes from `S2` through `S5` because tip `(3, 2)` beats `(2, 2)`, overwriting `X` with `Y` and erasing a confirmed update.

Raft closes this loophole with one strict rule: **a leader advances `commitIndex` by counting replicas only for entries from its current term.** Once a majority stores a term-4 entry (a new write or a blank no-op appended upon election), no lower-term node like `S5` can win an election. Committing that current-term entry indirectly and permanently commits `X` and every earlier entry in the prefix.

## Worked example

### Sizing a voting cluster

With `N` voters, `quorum = floor(N/2) + 1` and tolerable stopped voters equal `N - quorum`:

| Voters (`N`) | Quorum | Tolerable failures |
|---|---|---|
| 1 | 1 | 0 |
| 3 | 2 | 1 |
| 4 | 3 | 1 |
| 5 | 3 | 2 |
| 7 | 4 | 3 |

Compare `N = 4` and `N = 5` on the voter dial below:

- At `N = 4`, `quorum = 3`, giving `4 - 3 = 1` tolerable failure—the same as `N = 3` (`quorum = 2`), with extra sync cost and 2-versus-2 split deadlocks.
- At `N = 5`, `quorum = 3`, raising tolerance to `5 - 3 = 2` failures—surviving an unplanned crash during maintenance.

Placement matters too: putting all 5 voters in one availability zone leaves 0 survivors in a zone outage, while a `2 + 2 + 1` spread across three zones keeps at least 3 voters alive.

### Partition trace on `A`, `B`, and `C`

Try this sequence in the simulation further down (entries are `Leader-Term-Index`):

```text
Term 1: A wins votes from A, B (2/3) -> A leads.
Write:  A appends A-1-1; sync reaches B, C (3/3) -> commit 1.
Split:  Isolate A from {B, C}.
Write:  A appends A-1-2; sync hits 1/3 (< 2) -> A commit stays 1.
Term 2: B requests votes; C checks (1,1) >= (1,1) -> B leads.
Write:  B appends B-2-2, replicates to C (2/3, term 2) -> B commit 2.
Heal:   B sends AppendEntries (term 2) to A -> A steps down, overwrites A-1-2.
Final:  A, B, and C converge on committed log [A-1-1, B-2-2].
```

## How real systems do it

- **etcd** — Powers Kubernetes metadata with `etcd/raft`, typically running 3 or 5 voters across zones. A new leader appends a no-op entry to commit prior-term entries promptly, enables **Pre-Vote** by default, and serves linearizable reads via **ReadIndex**.
- **CockroachDB** — Splits tables into 64 MiB to 512 MiB key ranges and runs an independent Raft group per range (**Multi-Raft**), spreading range leaders across machines to scale writes.
- **TiKV** — Replicates 96 MiB RocksDB regions with Multi-Raft, batching `AppendEntries` RPCs and serving `GET /products/42` via ReadIndex or bounded **LeaseRead**.
- **HashiCorp Consul** — Runs `hashicorp/raft` across 3 or 5 dedicated voting servers while hundreds of hosts connect as non-voting clients so quorum replication stays fast.

## Edge cases and misconceptions

- **Misconception:** Reading locally from the leader always returns the newest catalog price. **Reality:** A newly isolated leader may not know a newer term started, so local reads can be stale; linearizable reads require a ReadIndex majority heartbeat or a bounded leader lease.
- **Misconception:** Adding one voter always improves availability. **Reality:** Moving from 3 to 4 voters raises quorum from 2 to 3 with no gain in failure tolerance (still 1) and creates 2-versus-2 deadlocks; clusters use odd counts.
- **Edge case:** Unbounded log growth. Replaying millions of catalog updates from index 1 would exhaust disk, so Raft engines compact committed prefixes into snapshots and catch up slow followers with `InstallSnapshot`.
- **Edge case:** Term inflation after a partition. An isolated follower repeatedly increments its term and can depose a healthy leader on reconnect; Pre-Vote checks whether a majority would vote for it *before* bumping the term.
- **Edge case:** Unsafe membership changes. Switching directly from 3 voters to 5 can allow two disjoint majorities mid-rollout, so Raft changes one voter at a time or uses two-phase joint consensus.

## Explaining it in an interview

Raft keeps a small odd voter group—typically 3 or 5 nodes—agreed on one ordered log despite minority crashes or partitions. Time advances in numbered terms with at most one leader per term, and voters reject candidates with staler `(last_term, last_index)` tips so new leaders keep every prior commit. The leader appends writes locally, replicates via `AppendEntries`, and commits only once a majority stores a current-term entry. An isolated old leader cannot commit alone and steps down when links heal so the new leader overwrites its uncommitted suffix.

### Likely follow-up questions

- **Q:** Why can't a leader commit an older-term entry once a majority holds it? **A:** In the Figure 8 scenario, a crashed node with a higher-term entry at that index could win a later election and overwrite it; waiting for a current-term entry on a majority seals the prefix safely.
- **Q:** How do you serve strongly consistent reads without logging every `GET /products/42`? **A:** Use ReadIndex: record `commitIndex`, confirm leadership via one majority heartbeat, wait for the state machine to apply through that index, and read locally (or use a bounded lease).
- **Q:** Why pick 5 voters instead of 3 or 7? **A:** Five voters tolerate 2 failures—surviving a crash during maintenance—whereas 3 tolerate only 1 and 7 add cross-zone latency for diminishing returns.
- **Q:** How do databases scale past Raft's single-leader write limit? **A:** They shard keys into small ranges and run one Raft group per range (Multi-Raft), spreading leaders across all machines.
