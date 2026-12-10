## The problem in plain words

Imagine three friends keeping copies of a shared shopping list. There is no "main" copy. When you add milk, you text whoever answers first, and as long as two of the three confirm, you consider it written down. If one friend's phone is off, someone else holds a note to pass on later. Every so often, the friends compare lists and fill in anything one of them missed.

That is **leaderless replication**, the design popularised by Amazon's Dynamo paper and used by Cassandra, ScyllaDB and Riak. The catalog uses it for shopping carts, where staying writable matters more than anything else. A shopper who can't add an item to the cart because one database node is rebooting will leave.

With a single leader, all writes go to one node, and when it fails a new leader must be elected before writes resume. In a leaderless store, any replica can accept a write at any time, so a failed node doesn't stop writes. The price is that replicas drift apart and need several background mechanisms to converge, and those mechanisms have sharp edges. The trace explorer below shows a write succeeding while a replica is down, and how a deleted item can come back to life.

## Key terms

- **Replication factor (N)** — How many replicas store each key, typically 3.
- **Write quorum (W) and read quorum (R)** — How many replicas must acknowledge a write, or answer a read, before the operation succeeds.
- **Sloppy quorum** — Accepting writes on substitute nodes outside a key's usual replica set when some home replicas are unreachable.
- **Hinted handoff** — A substitute node keeps a write together with a "hint" naming the intended replica, and delivers it when that replica returns.
- **Read repair** — During a read, sending the newest version back to replicas that returned an older one.
- **Anti-entropy** — A background process that compares replicas and copies over missing data.
- **Merkle tree** — A tree of hashes in which each parent hashes its children, so two replicas can find differences by comparing a few hashes.
- **Tombstone** — A marker recording that a key was deleted, kept for a while so the delete can reach every replica.

## How it works, step by step

### 1. Writes and reads go to several replicas

Each key, such as `cart:alice`, is hashed onto a ring of nodes, and the next N nodes clockwise hold its replicas. A client (or a coordinator node acting for it) sends a write to all N replicas and reports success once W of them acknowledge. A read asks replicas and returns once R have answered, choosing the newest version among them.

If `W + R > N`, every read quorum overlaps every write quorum in at least one replica, so a read normally sees the latest acknowledged write. With `N = 3, W = 2, R = 2`, you can lose one replica and still read and write. The quorum lesson in this module covers this overlap in depth.

### 2. Sloppy quorums and hinted handoff

Suppose replica C, one of `cart:alice`'s three home replicas, is down. A strict quorum write needs two of A, B and C, and A and B suffice. But if two home replicas were down, a strict quorum would fail. With a **sloppy quorum**, the coordinator writes to the next healthy node on the ring, D, instead.

D stores the write with a **hint**: "this belongs to C". When C comes back, D delivers the write and deletes its copy. This keeps the cart writable through outages, but notice the catch: during the outage, the write lives on A, B and D, while a read may consult A, B and C. `W + R > N` no longer guarantees overlap, because the quorums were drawn from different sets.

### 3. Read repair

When a read collects answers from several replicas and sees that one is behind, it writes the newest version back to that replica. This heals frequently read keys quickly. Keys that are rarely read are never repaired this way, which is why a background process is also needed.

### 4. Anti-entropy with Merkle trees

Comparing two replicas key by key would mean sending every key across the network. Instead, each replica builds a **Merkle tree** over a range of keys:

1. Split the key range into buckets and hash the contents of each bucket. These are the leaves.
2. Hash pairs of leaves to form parents, and repeat up to a single root hash.
3. Two replicas exchange root hashes. If the roots match, the whole range is identical and nothing more is sent.
4. If they differ, compare the two children and descend only into subtrees whose hashes differ, until reaching the buckets that differ. Then copy only those keys.

With a million buckets and a handful of differences, replicas exchange a few dozen hashes instead of a million.

### 5. Gossip for membership

Nodes need to know who is in the cluster and who seems to be down. With **gossip**, each node periodically picks a random peer and exchanges its view of the cluster, including heartbeat counters for every node it knows. News spreads like a rumour: the number of informed nodes roughly doubles each round at first. For push gossip, the expected number of rounds to reach all N nodes is about `log₂N + ln N`.

### 6. Conflicts

Two devices can update the same cart on different replicas at the same time. The store must either keep both versions as **siblings**, tracked with version vectors and merged by the application (for a cart, take the union of items), or apply **last-writer-wins** by timestamp, which is simple but silently drops one of the edits.

## Worked example

**Gossip spread.** For a 100-node cluster gossiping once per second:

- Rounds: `log₂100 + ln 100 ≈ 6.64 + 4.61 ≈ 11.2`.
- So news of a failure reaches every node in roughly 11 seconds.

| Cluster size | Expected rounds | Seconds at 1 round/s |
|---|---|---|
| 10 | 5.6 | about 6 |
| 100 | 11.2 | about 11 |
| 464 | 15.0 | about 15 |
| 1,000 | 16.9 | about 17 |

The simulation further down plots this model; find the largest cluster that still converges within 15 rounds.

**Resurrected delete.** Cassandra's default tombstone grace period (`gc_grace_seconds`) is 10 days. Follow this timeline for a cart item:

1. Day 0: replica C goes down for maintenance and stays down.
2. Day 1: Alice removes the item. A and B store tombstones; C misses the delete.
3. Day 11: the grace period passes and compaction on A and B purges the tombstones. Now A and B have no record of the item at all.
4. Day 12: C returns with the old item. Anti-entropy sees C has data that A and B lack and copies it back.

The deleted item reappears in Alice's cart. The rule that prevents this: **run a full repair on every node more often than the grace period**, and never bring back a node that has been offline longer than the grace period without wiping it first.

## How real systems do it

- **Apache Cassandra**: Lets you choose consistency per request (`ONE`, `QUORUM`, `LOCAL_QUORUM`, `ALL`), stores hints for a configurable window (`max_hint_window`, three hours by default), uses Merkle trees in `nodetool repair`, and resolves conflicts by last-writer-wins per column.
- **ScyllaDB**: Is compatible with Cassandra's model and offers row-level repair, which compares hashes for smaller ranges to reduce repair traffic.
- **Riak**: Followed the Dynamo paper closely, with sloppy quorums, hinted handoff, active anti-entropy using Merkle trees, and siblings with dotted version vectors for conflicts.
- **Amazon Dynamo** (the original internal system, not DynamoDB): Introduced this combination for the shopping cart and merged conflicting carts by taking the union of their items.

## Edge cases and misconceptions

- **Misconception:** `W + R > N` always guarantees you read the latest write. **Reality:** Not with sloppy quorums, concurrent writes, or failed writes that reached fewer than W replicas but weren't rolled back.
- **Misconception:** A write that "failed" did nothing. **Reality:** It may have reached some replicas, and read repair can later spread it everywhere. Leaderless stores do not roll back partial writes.
- **Edge case:** Clock skew with last-writer-wins. A node whose clock runs 5 seconds fast wins every conflict for 5 seconds, discarding newer edits from other nodes.
- **Edge case:** A replica is offline longer than the grace period. Deleted data comes back unless the node is rebuilt from scratch.
- **Misconception:** Hinted handoff is enough to keep replicas in sync. **Reality:** Hints expire after a window and are lost if the substitute node fails. Anti-entropy repair is still required.

## Explaining it in an interview

For a cart that must always accept writes, I would use a leaderless store with N=3 and quorum reads and writes. Any replica can coordinate a write, and a sloppy quorum with hinted handoff keeps writes flowing while a home replica is down. Read repair heals frequently read keys, and scheduled anti-entropy compares Merkle trees so only differing ranges are copied, run more often than the tombstone grace period so deletes don't come back. Gossip spreads membership in about log N rounds. Concurrent cart edits are kept as siblings and merged by union, because last-writer-wins would drop items.

### Likely follow-up questions

- **Q:** Why not a single leader with failover? **A:** Failover takes seconds to tens of seconds, during which writes fail. For a cart, accepting writes everywhere and merging later is a better trade.
- **Q:** How does a Merkle tree reduce repair cost? **A:** Matching subtree hashes prove entire ranges equal, so replicas only exchange hashes along the paths to differing buckets, then copy those buckets.
- **Q:** How would you make reads strongly consistent? **A:** Use strict quorums with `W + R > N`, avoid sloppy quorums for that data, and resolve conflicts deterministically. Linearizable reads also need extra coordination, which is why some stores offer a separate lightweight-transaction path.
- **Q:** What does the union merge get wrong? **A:** A removed item can reappear if one sibling still contains it. Tracking removals explicitly, as some CRDTs do, fixes this.
