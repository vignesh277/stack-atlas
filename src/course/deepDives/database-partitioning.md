## The problem in plain words

Picture a public library whose card catalog outgrows one wooden cabinet, leaving librarians queued up to file new arrivals into that single drawer set. Making three photocopies of the cabinet (replication) lets more visitors browse at once, yet every new card still enters the master cabinet, which is still overflowing. Eventually, the library splits the alphabet across four cabinets—A–F, G–M, N–S, and T–Z—so each holds a quarter of the cards and four librarians file in parallel.

Your online shop hits that same ceiling as the catalog grows. Caching and read replicas absorb reads, yet one primary PostgreSQL server still owns every row and commits every price edit, stock change, and new listing. Once storage outgrows one machine or write throughput saturates one primary, adding replicas stops helping.

**Database partitioning** (commonly called **sharding**) divides your catalog horizontally across independent servers so each **shard** owns a disjoint slice of keys. In the explorer below, `App server A` and `App server B` route `GET /products/42` and `PUT /products/42` directly to the shard owning key `42`. Independent writes now run in parallel, at the cost of routing rules, rebalancing work, and traffic skew.

## Key terms

- **Partition (shard)** — An independent database slice that owns a disjoint subset of keys and serves reads and writes for them.
- **Shard key (partition key)** — The column (such as `product_id` or `merchant_id`) passed into the routing rule to pick a row's owner.
- **Range partitioning** — Assigning contiguous blocks of sorted keys (like product IDs `0–127` on Shard 1 and `128–255` on Shard 2) to each shard.
- **Hash partitioning** — Applying a deterministic hash function to the shard key before assigning a shard so neighboring keys spread evenly.
- **Consistent hashing** — A ring-based hash mapping where keys and shard tokens sit on a circle, minimizing key movement when shards are added or removed.
- **Virtual node (vnode)** — One of multiple token positions assigned to one physical shard on a hash ring to smooth uneven key intervals.
- **Hot spot and scatter-gather** — A hot spot is a shard overloaded by busy keys; scatter-gather is a query that fans out to every shard and merges results because it lacks the shard key.

## How it works, step by step

First separate two ideas that beginners often merge: **replication** controls how many *copies* of a row exist, while **sharding** controls which machine *owns* it. Replicating puts product `42` on every copy; sharding puts product `42` on one owner shard and product `43` on another. Production clusters combine both so every shard has replicas.

### Three ways to map keys to shards

Every `GET /products/42` needs a fast, deterministic rule to locate its owner. The simulation further down compares three placement schemes across `256` product IDs:

1. **Range partitioning.** Divide sorted keys into contiguous spans, like `0–127` on `Shard 1` and `128–255` on `Shard 2`. Ordered scans (`WHERE product_id BETWEEN 100 AND 120`) hit one shard, but auto-incrementing IDs or current timestamps funnel almost all new writes onto the top shard.
2. **Modulo hashing (`hash(key) % N`).** Hash the shard key with a uniform function (like FNV-1a or MurmurHash) and take the remainder modulo shard count `N`. Sequential IDs scatter evenly, but scaling from `N` to `N + 1` changes the remainder for most keys, shuffling data even between *existing* shards.
3. **Consistent hash ring with virtual nodes.** Bend the 32-bit hash space (`0` to `2^32 - 1`) into a circle and place each shard at one or more hashed **token** positions. To route product `42`, hash `"product-42"` onto the ring and walk clockwise to the first token at or after that hash, wrapping past the end to the smallest token.

Why does a consistent hash ring beat modulo hashing during growth? Adding `Shard 3` leaves all existing tokens for `Shard 1` and `Shard 2` fixed. Only intervals directly counter-clockwise of `Shard 3`'s new tokens move—about `1 / N` of keys—while everything else stays put.

Why add **virtual nodes** instead of one token per shard? With one token per shard, random spacing easily gives one machine `70%` of the ring and another `30%`. Giving each shard multiple tokens (`4` to `12` in the lab below, or dozens in production) slices the ring into smaller arcs, smoothing key counts, weighting bigger hosts with more tokens, and spreading failure recovery across every survivor.

> Virtual nodes balance how many keys each shard owns, never how popular one key is—every lookup for product `42` still converges on its single owner.

### Request routing and live rebalancing

That lookup runs in one of three places: **client-side routing** (apps cache the shard map), a **routing proxy tier** (apps send SQL to stateless proxies), or **coordinator nodes** (any database node forwards queries to the owner).

Live rebalancing is harder than updating a formula because a new shard starts empty. Safe migrations copy a snapshot of moving ranges, stream concurrent writes until the new shard catches up, execute an atomic metadata cutover (briefly fencing writes so reads and writes agree on the owner), and delete moved rows from the old shard.

## Worked example

Trace the clockwise ring rule from the Python exercise at the end, then compute rebalancing cost and hot-key skew.

### Clockwise ownership on a small ring

Take a `0–99` ring with sorted tokens `(12, "A")` and `(74, "B")`. Walk clockwise to the first token `>= key_position`, wrapping to index `0` past the end:

```
ring = [(12, "A"), (74, "B")]

key 15 -> first token >= 15 is 74  -> Shard B
key 74 -> exact match at 74        -> Shard B
key 81 -> no token >= 81, wrap     -> Shard A
```

### Rebalancing and hot-spot arithmetic

Suppose your catalog serves `1,200 reads/s` across `4` equal shards (`300 reads/s` each) with no cross-shard queries. To keep every shard at or below `240 reads/s`, scale to `1,200 / 240 = 5` shards.

Compare how many rows move in a `1,000,000`-product catalog when scaling from `4` to `5` shards:

```
Modulo (hash % 4 vs hash % 5):
  Only 4 of every 20 residues (0, 1, 2, 3) match -> 20% stay
  Keys moved = 80% of 1,000,000 = 800,000 products

Consistent hash ring (4 -> 5 shards):
  New shard claims ~1 / 5 of the ring
  Keys moved = ~20% of 1,000,000 = ~200,000 products
```

Now keep `5` shards and `1,200 reads/s`, but suppose a flash sale sends `50%` (`600 reads/s`) to one hot product on `Shard 2`, while the other `600 reads/s` spread evenly (`120 reads/s` per shard):

| Shard | Background | Hot key | Total reads/s | vs `240` limit |
|---|---|---|---|---|
| Shard 1 | `120` | `0` | `120` | `50%` |
| Shard 2 | `120` | `600` | `720` | `300%` (overloaded) |
| Shard 3 | `120` | `0` | `120` | `50%` |
| Shard 4 | `120` | `0` | `120` | `50%` |
| Shard 5 | `120` | `0` | `120` | `50%` |

The fleet mean is still `240 reads/s`, yet `Shard 2` is failing at triple its ceiling. Toggle **Send 200 extra reads to this key** in the simulation further down and raise virtual nodes to see the hot shard stay spiked.

## How real systems do it

- **Amazon DynamoDB** hashes each item's partition key to pick a storage partition and optionally sorts items within it by a sort key, giving both uniform spread and fast within-entity scans. Partitions split automatically, yet one partition key remains capped by per-partition throughput (`1,000` write or `3,000` read capacity units).
- **Apache Cassandra** runs a consistent hash ring (`Murmur3Partitioner`) with virtual nodes (`num_tokens`, commonly `16`). Any node acts as a coordinator, hashing the partition key and forwarding queries directly to the owning replica set.
- **Redis Cluster** divides keys into `16,384` fixed hash slots (`CRC16(key) mod 16384`) assigned across primaries. Rebalancing migrates discrete slots, and hash tags like `{merchant:7}:product:42` force related keys onto one slot.
- **Vitess (MySQL) and Citus (PostgreSQL)** bring sharding to relational engines. Vitess routes SQL through stateless `vtgate` proxies via a `VSchema` and streams binlogs for online `Reshard` migrations; Citus hashes a distribution column across worker nodes, pushing single-shard queries down and coordinating cross-shard aggregates.

## Edge cases and misconceptions

- **Misconception:** More virtual nodes fix a hot product. **Reality:** Virtual nodes balance *distinct* key counts, not per-key traffic; every request for product `42` still hits one owner, so hot reads need caching or replicas and hot writes need key salting (`product:42#0` through `#9`).
- **Misconception:** Sharding automatically improves availability. **Reality:** Without replicas per shard, losing 1 of 5 shards takes `20%` of the catalog offline; sharding scales capacity, while replication provides fault tolerance.
- **Edge case:** Shard keys that break secondary queries. Sharding by `product_id` keeps `GET /products/42` single-shard, but a merchant's report over all their products must scatter-gather every shard; sharding by `merchant_id` flips the trade-off and risks mega-merchant hot spots.
- **Edge case:** Cross-shard joins and transactions. Atomic updates spanning shards need distributed coordination like two-phase commit, adding round trips and lock stalls; most designs co-locate related rows under one shard key or use asynchronous sagas.
- **Edge case:** Partial outages during scatter-gather. When one shard fails, single-key lookups on healthy shards still succeed, but a full-catalog search must explicitly choose whether to fail closed or return partial results marked degraded.

## Explaining it in an interview

Position sharding as a step you earn only after vertical scaling, caching, and read replicas no longer absorb your write rate or storage size, because it adds lasting operational complexity. Pick the shard key from your dominant access path—such as `product_id` for catalog lookups—and pair it with an asynchronous secondary index for cross-shard queries like merchant reports. Use consistent hashing with virtual nodes or fixed hash slots so scaling moves roughly `1 / N` of keys instead of reshuffling the catalog, and replicate every shard so one machine failure never drops part of the key space. Call out hot-key skew and scatter-gather tail latency upfront, along with caching, key salting, and per-shard deadlines.

### Likely follow-up questions

- **Q:** How do you protect a shard from a viral flash-sale product? **A:** Put Redis or CDN caching and read replicas in front of hot reads; for hot writes like stock or click counters, salt the key across `N` buckets (`product:42#0..#9`) to spread writes and aggregate totals asynchronously.
- **Q:** For a marketplace, should you shard by `product_id` or `merchant_id`? **A:** `product_id` spreads load evenly and keeps `GET /products/42` single-shard, while `merchant_id` keeps merchant dashboards single-shard at the risk of mega-merchant hot spots; pick for the primary path and serve the secondary path from a separate index.
- **Q:** Why prefer consistent hashing or fixed slots over `hash(key) % N`? **A:** Changing `N` in modulo hashing remaps roughly `N / (N + 1)` of keys, triggering huge migrations; consistent hashing and fixed slots move only about `1 / N` of keys directly to the new shard.
- **Q:** What should a catalog search return if one of eight shards times out? **A:** Enforce a tight per-shard timeout so one slow shard never blocks the fleet, then follow the contract: fail closed for financial or inventory totals, or return partial search results with a degraded flag for browsing.
