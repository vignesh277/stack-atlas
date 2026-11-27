## The problem in plain words

Picture a hardware store with a front counter and a large warehouse in the back. Walking to the warehouse for screws takes 40 seconds. Because ninety percent of customers buy the same twenty best-sellers, the clerk keeps a tray of those items under the counter, where grabbing one takes 2 seconds. The warehouse remains the complete inventory, while the tray absorbs almost all foot traffic.

An online shop faces the same bottleneck as catalog traffic grows. Every `GET /products/42` request makes the app server query PostgreSQL across the network. Databases do durable, heavy work: parsing SQL, managing locks, writing transaction logs, and handling seller updates. When a featured sale sends hundreds of identical reads per second for one product row, repeating that query burns database capacity and slows every shopper.

Adding a **Redis cache** keeps a fast, in-memory copy of popular products near your app servers. Warm reads return in a couple of milliseconds without touching PostgreSQL, which stays the durable source of truth. The trade-off is freshness and failure planning: you must decide how long cached prices stay valid, how seller edits clear them, and how PostgreSQL survives if Redis restarts empty or fails. Trace hits, misses, and outages in the explorer below, and test hit rates in the simulation further down.

## Key terms

- **Cache-aside (lazy loading)** — A pattern where the app checks the cache first, reads the database on a miss, and writes the result into the cache for later readers.
- **Cache hit and cache miss** — A hit means the key exists in the cache and has not expired; a miss means it is absent or expired and must be fetched from the database.
- **Hit ratio** — The share of read requests served by the cache, which sets how much load reaches the database.
- **Time to live (TTL)** — A duration attached to a cached key after which the entry expires and stops being returned.
- **Eviction** — Removing entries before their TTL expires because the cache hit its memory limit and needs space for newer keys.
- **Cache invalidation** — Explicitly deleting or replacing a cached key after a database write so shoppers stop seeing stale prices.
- **Cache stampede (thundering herd)** — A burst of identical database queries when a hot key expires and many concurrent readers miss simultaneously.

## How it works, step by step

### The cache-aside read path

In **cache-aside**, the application coordinates Redis and PostgreSQL; the two stores never talk directly:

1. The app receives `GET /products/42` and forms a deterministic key such as `product:42`.
2. The app calls `GET product:42` on Redis over the private network with a short timeout (a few milliseconds).
3. On a **cache hit**, Redis returns the cached JSON in ~1–2 ms, and the app replies `200 OK` without touching PostgreSQL.
4. On a **cache miss**, the app queries PostgreSQL (roughly 12–40 ms), writes the result into Redis with a TTL (`SET product:42 payload EX 60`), and returns the response.

```
def get_product(product_id):
    key = f"product:{product_id}"
    cached = redis.get(key, timeout_ms=8)
    if cached is not None:
        return cached
    row = postgres.query("SELECT * FROM products WHERE id = $1", product_id)
    if row is not None:
        redis.set(key, serialize(row), ex=60)
    return row

def update_price(product_id, new_price):
    postgres.execute("UPDATE products SET price = $1 WHERE id = $2", new_price, product_id)
    redis.delete(f"product:{product_id}")
```

Teams start with cache-aside because only requested products consume RAM, and if Redis restarts empty, normal traffic refills the active working set automatically.

### Freshness, TTLs, and invalidation

Two controls keep prices trustworthy:

- **Time to live (TTL)** bounds worst-case staleness. With `EX 60`, even a missed invalidation or manual database edit clears within a minute. Longer TTLs raise reuse; shorter TTLs tighten freshness at the cost of extra misses.
- **Explicit invalidation on writes** gives fast normal-case freshness. After committing a price edit to PostgreSQL, the app calls `DEL product:42` so the next reader refills the fresh value.

Why delete (`DEL`) rather than overwrite (`SET`) on writes? If Write 1 commits `$20` and Write 2 commits `$25`, PostgreSQL holds `$25`. If network timing applies Write 2's `SET $25` before Write 1's `SET $20`, Redis sticks on `$20` until expiry. Deleting avoids out-of-order writer overwrites, though a subtler race with slow readers remains.

### Memory limits and eviction

RAM is finite, so production Redis caches always set `maxmemory`. Once full, Redis **evicts** entries before their TTL expires. Catalog caches typically pick **LRU** (Least Recently Used) or **LFU** (Least Frequently Used): LRU adapts quickly to shifting trends, while LFU prevents one-time crawlers from flushing out best-sellers. In the simulation further down, shrinking capacity below the 8-product hot set triggers churn and pulls the measured hit rate far below the 85% hot-key share.

### Surviving a cold cache or Redis outage

A high hit rate hides a steep failure cliff.

> Dropping from a 90% cache hit ratio to 0% does not increase database traffic by 10%—it multiplies database traffic by 10×.

When Redis crashes or starts empty, every read misses. Set a tight Redis timeout (5–10 ms) so app workers fail over fast instead of hanging. Protect PostgreSQL with **request coalescing** (collapsing simultaneous misses for `product:42` into one SQL query), fallback rate limits or circuit breakers, and key pre-warming before shifting traffic onto a cold cluster.

## Worked example

Use the exact model from the Python exercise at the end of this lesson. Every request pays `cache_ms`, and only the miss fraction (`1 - hit_ratio`) pays `db_ms` (ignoring queuing and fill cost):

```
miss_fraction   = 1 - hit_ratio
database_rps    = total_rps * miss_fraction
mean_latency_ms = cache_ms + miss_fraction * db_ms
```

First, verify the Python exercise sample: `100 reads/s`, `75%` hit ratio, `cache_ms = 2 ms`, `db_ms = 20 ms`. Here `miss_fraction = 0.25`, giving `database_rps = 25 reads/s` and `mean_latency_ms = 2 + 0.25 × 20 = 7.0 ms`.

Now apply the lesson's `1,000 reads/s` catalog load with the simulation's default latencies (`cache_ms = 2 ms`, `db_ms = 40 ms`):

- **Warm steady state (90% hit ratio)**: PostgreSQL sees `1,000 × 0.10 = 100 reads/s`, and mean latency drops to `2 + 0.10 × 40 = 6.0 ms`.
- **Cold cache (0% hit ratio)**: PostgreSQL jumps from `100` to `1,000 reads/s` (`10×` load), and mean latency rises to `42.0 ms`.
- **Redis down with an 8 ms timeout (as in the explorer below)**: Every request waits `8 ms` before falling back to PostgreSQL, sending `1,000 reads/s` at `48.0 ms` before queuing. If PostgreSQL sustains only `250 reads/s`, the extra `750 reads/s` queue and fail unless you shed or coalesce load.

| Scenario (1,000 req/s) | Hit ratio | Database reads/s | Load vs. 90% baseline | Modeled mean latency |
|---|---|---|---|---|
| Very hot catalog | 99% | 10 reads/s | 0.1× | 2.4 ms |
| Warm cache | 90% | 100 reads/s | 1.0× | 6.0 ms |
| Degraded hit rate | 75% | 250 reads/s | 2.5× | 12.0 ms |
| Cold cache | 0% | 1,000 reads/s | 10.0× | 42.0 ms |
| Redis down (8 ms timeout) | 0% | 1,000 reads/s | 10.0× | 48.0 ms (pre-queue) |

In the simulation further down, even with plenty of capacity, the measured hit rate stays below the 85% hot-key share because an empty start forces initial misses and short TTLs (1 second) expire hot keys repeatedly.

## How real systems do it

- **Redis**: Executes commands on a single main event loop for sub-millisecond reads without lock contention. Operators pair `maxmemory` with `allkeys-lru` or `allkeys-lfu`, set atomic TTLs via `SET key val EX 60`, use `UNLINK` for large keys, and restrict port `6379` to private subnets with TLS and ACLs.
- **Memcached**: Ideal when you only need ephemeral key-value caching without persistence or rich data types; its multi-threaded slab allocator scales smoothly across CPU cores.
- **PostgreSQL `shared_buffers` and OS page cache**: Databases already cache hot disk pages in RAM, but Redis still wins when offloading SQL parsing, joins, JSON assembly, and connection-pool load from the database host.
- **Go `singleflight` and NGINX `proxy_cache_lock`**: Production stacks stop stampedes by collapsing duplicate misses—Go's `singleflight` turns 200 concurrent misses for `product:42` into one DB query, and NGINX's `proxy_cache_lock on` does the same at the proxy layer.

## Edge cases and misconceptions

- **Edge case:** Read-miss vs. write-invalidation race (this lesson's challenge). Reader 1 misses `product:42`, reads old price `$20` from PostgreSQL, and pauses. A seller commits `$25` and sends `DEL product:42`. Reader 1 resumes and runs `SET product:42 $20 EX 300`, pinning stale `$20` until expiry. Bound this with short TTLs, version-checked Lua writes, or CDC-driven invalidations.
- **Edge case:** Cache stampede on synchronized expiry. If `product:42` takes 500 reads/s and expires cleanly on the minute, hundreds of workers miss together. Add TTL jitter (`60 s ± 10 s`) and coalesce concurrent misses per key.
- **Edge case:** Cache penetration from nonexistent keys. Repeated requests for `product:99999999` miss Redis, find zero DB rows, and never populate the cache. Cache short-lived negative sentinels (`"MISSING"` for 20 s) or reject invalid IDs early.
- **Misconception:** A 90% hit ratio means PostgreSQL only ever needs 10% capacity. **Reality:** One Redis restart or flush sends 100% of traffic to PostgreSQL; plan degraded headroom, read replicas, or fallback rate limits.
- **Misconception:** Caching always lowers latency. **Reality:** Every miss is slower than calling PostgreSQL directly because it pays both Redis and the database; low-reuse workloads waste RAM and hurt latency.
- **Misconception:** Redis frees expired keys the exact millisecond TTL hits zero. **Reality:** Lazy expiry guarantees readers never see expired data, while periodic random sampling reclaims untouched expired memory gradually.

## Explaining it in an interview

For a read-heavy product catalog dominated by hot items, I would place Redis in front of PostgreSQL using cache-aside. On `GET /products/42`, the app checks Redis first—answering hits in 1–2 ms—and on a miss reads PostgreSQL and caches the payload with a bounded TTL. Price updates commit to PostgreSQL first and delete the cached key so the next read refills fresh data, while TTL bounds staleness from races or missed deletes. Because losing a 90% hit rate multiplies database load by 10×, I set short Redis timeouts, enforce `maxmemory` with LRU or LFU eviction, protect PostgreSQL with request coalescing and fallback rate limits, and still check PostgreSQL directly for authoritative checkout prices.

### Likely follow-up questions

- **Q:** How can a stale price return right after `DEL` on write? **A:** A slow concurrent miss that read the old price before the write can execute `SET` after `DEL`. Short TTLs cap exposure, and version-checked Lua writes or CDC invalidation prevent stale overwrites.
- **Q:** How do you prevent a cache stampede when a hot key expires? **A:** Combine jittered TTLs, per-key request coalescing (`singleflight` or a short mutex), and optional proactive background refresh for top keys.
- **Q:** Should checkout read the price from Redis? **A:** No. Brief staleness on catalog browsing is acceptable, but billing requires authoritative data from PostgreSQL.
- **Q:** When is write-through better than cache-aside? **A:** Write-through fits workloads where newly written rows are almost always read immediately; for an online shop with bulk updates to rarely viewed SKUs, cache-aside avoids filling RAM with cold entries.
