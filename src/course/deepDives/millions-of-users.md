## The problem in plain words

Imagine designing a commuter rail line for a city of one million residents. That headline number alone tells you almost nothing about how many trains to buy. You need to know how many people ride each day, how many trips they take, how tightly trips cluster at 8:30 AM rush hour, and whether service continues when one train breaks down.

Scaling an online shop works the same way. "One million users" is a marketing milestone, not a capacity plan. Two shops with one million registered accounts can differ in load by orders of magnitude depending on active shoppers, reads per visit, peak concentration, object sizes, and freshness rules.

Without turning audience size into peak demand per tier, teams either overbuild early or miss a bottleneck—like PostgreSQL collapsing during a Redis outage or an availability zone failure removing half the fleet. Scaling cleanly ties every component to a workload, a correctness rule, and a failure budget.

## Key terms

- **Daily active users (DAU)** — Distinct shoppers interacting with the shop in a 24-hour window, usually far smaller than total registered accounts.
- **Peak QPS** — The highest sustained queries per second during busy periods, estimated by multiplying average QPS by a peak-to-average factor.
- **Tail latency** — Slowest-percentile response times, such as p95 or p99, exposing queuing delays long before average latency rises.
- **Availability zone (AZ)** — An isolated data center facility inside a cloud region with independent power, cooling, and networking.
- **N+1 redundancy** — Running at least one extra instance beyond peak demand so a single-host failure does not drop requests.
- **Content delivery network (CDN)** — Edge caches placed close to shoppers that serve static product images without touching origin app servers.
- **Degraded capacity** — The throughput and freshness your catalog sustains while an app server, cache, or entire zone is offline.

## How it works, step by step

Turning "millions of users" into a defensible catalog design follows four stages, from workload math to failure verification.

### 1. Convert audience size into average and peak QPS

Never size servers from registered accounts; start from active behavior over a fixed window.

1. Estimate **daily active users (DAU)** and requests per active user per day (such as `20` product reads per shopper).
2. Divide daily requests by `86,400` seconds per day to get the 24-hour average rate.
3. Multiply by a **peak-to-average multiplier** (typically `3x` to `6x` for evening peaks, higher for flash sales) to estimate **peak QPS**.
4. Treat that multiplier as a starting hypothesis and replace it with measured request traces once real traffic exists.

### 2. Split traffic across reads, writes, and static media

One combined QPS figure hides vastly different costs. Split work along the paths shown in the explorer below.

1. Separate **catalog reads** (`GET /products/42`) from **seller writes** (`PUT /products/42`). A warm Redis cache absorbs 80% to 95% of repeated reads, whereas every write reaches the authoritative PostgreSQL primary and invalidates or updates cached copies.
2. Separate **small JSON API payloads** from **large product images**. Photos are typically 50 KiB to 300 KiB—far larger than JSON—and rarely change once uploaded.
3. Store versioned images in object storage (the Image bucket) behind an **Image CDN** with long cache lifetimes so browsers fetch image bytes from the edge without touching app servers.

### 3. Size every tier separately with failure headroom

Every request crosses multiple tiers, and the narrowest tier caps the shop. Size compute, cache, storage, and bandwidth independently, staying below saturation so queuing does not spike **tail latency**.

1. **App tier:** Divide peak QPS by one instance's sustainable throughput, round up, and add spare capacity—at least **N+1 redundancy** for one host failure, or enough headroom across three AZs to lose a full zone.
2. **Cache tier:** Size Redis memory for the active working set of hot products and check CPU and network ceilings.
3. **Database tier:** Sum cache-miss reads, all writes, and background jobs to size PostgreSQL. Add read replicas across AZs for catalog misses and failover, keeping databases strictly in private subnets.
4. **Bandwidth:** Multiply peak read rate by response size (in bits per second) for API egress, and compute CDN image bandwidth separately.

> Size your architecture for peak traffic minus one failure, not for daily average traffic with every server healthy.

### 4. Stress-test failures and define degraded behavior

Verify three concrete failure modes before trusting your diagram.

1. **One app instance fails:** Health probes remove it, the load balancer shifts traffic to survivors, stateless sessions stay intact, and N+1 headroom protects p99 latency.
2. **Redis fails or starts cold:** Losing a 90% hit rate multiplies database read load by 10x. Protect PostgreSQL with short cache timeouts, request coalescing for duplicate hot-key misses, read replicas, and controlled rate limiting during warm-up.
3. **One availability zone fails:** Multiple app servers, a cache node, or a replica disappear together. Spread stateless apps across three AZs and confirm surviving zones still cover peak load.

Match freshness to each operation: public browsing can tolerate brief replication lag or cached copy, while a seller price update (`PUT /products/42`) must commit to the authoritative PostgreSQL primary and read back from the primary or a caught-up replica.

## Worked example

Start with the lesson's baseline shop: `1,000,000` daily shoppers making `20` reads each, a `5x` peak multiplier, and a `90%` warm cache hit ratio at peak.

```text
Daily reads        = 1,000,000 * 20       = 20,000,000 reads/day
Average read QPS   = 20,000,000 / 86,400  = 231.5 reads/s (~231 reads/s)
Peak read QPS      = 231.5 * 5            = 1,157.4 reads/s (~1,157 reads/s)
DB reads (90% hit) = 1,157.4 * (1 - 0.90) = 115.7 reads/s (~116 reads/s)
DB reads (0% hit)  = 1,157.4 * 1.00       = 1,157.4 reads/s (10x surge)
```

At `250 req/s` per healthy app instance (matching the sizing simulation further down), `ceil(1,157 / 250) = 5` active instances plus `1` spare gives `6` instances (`1,250 req/s` surviving after one crash). To survive losing a full zone across 3 AZs, place `3` instances per zone (`9` total) so `6` survivors still serve `1,500 req/s`.

Size images separately. If each product view loads two `150 KiB` photos (`300 KiB` total) at `1,157.4` views/s:

```text
Image bandwidth = 1,157.4 * 300 * 1,024 * 8 / 1,000,000,000 = 2.84 Gb/s
```

Serving `2.84 Gb/s` of images from 6 app servers would choke API traffic; an Image CDN over object storage keeps those bytes at the edge.

Compare that baseline with the default workload in the sizing simulation further down (`2M` DAU, `12` req/user/day, `6x` peak, `5%` writes, `80%` hit rate, `16 KiB` JSON responses):

| Metric | 1M DAU baseline (reads only) | Simulation default (2M DAU, 5% writes) |
|---|---|---|
| Average traffic | 231 reads/s | 278 req/s |
| Peak traffic | 1,157 reads/s | 1,667 req/s (1,584 reads + 84 writes) |
| App instances (N+1 at 250 req/s) | 6 instances | 8 instances |
| Warm DB ops/s | 116 reads/s | 400 ops/s (317 miss reads + 84 writes) |
| Cold-cache DB ops/s | 1,157 reads/s | 1,667 ops/s |
| Read payload bandwidth | Depends on JSON size | 207.5 Mb/s (at 16 KiB/read) |

Even a `5%` write share creates `84 / 400 = 21%` of warm database operations because writes never hit the read cache. Experiment with those sliders in the simulation further down, then build the peak estimator in the Python exercise at the end.

## How real systems do it

- **Amazon CloudFront or Fastly with Amazon S3** serve immutable, versioned product images (such as `products/42-v3.webp`) with long `Cache-Control` lifetimes so edge locations deliver most media bytes close to shoppers.
- **AWS Application Load Balancer (ALB) with Auto Scaling Groups** distributes stateless apps across three availability zones, drains connections during deploys, and scales out before queuing hurts p99 latency.
- **PostgreSQL with streaming read replicas (such as RDS or Aurora)** pairs a primary with a cross-AZ standby for failover, routes read misses to replicas, and keeps database access inside private subnets.
- **Redis (such as ElastiCache or Redis Cluster)** caches hot product JSON in sub-millisecond memory across zones with bounded `maxmemory` and LRU eviction.
- **Prometheus, OpenTelemetry, and Grafana** track real peak-to-average curves, p95/p99 latency, cache hit ratios, and per-AZ load so teams replace initial guesses with measured profiles.

## Edge cases and misconceptions

- **Misconception:** Registered user count tells you how many servers to buy. **Reality:** Only active users, request frequency, and peak concentration create load; ten million dormant accounts can generate less traffic than half a million daily shoppers.
- **Misconception:** Sizing for average QPS plus 20% is safe. **Reality:** Traffic spikes 3x to 10x during evenings and promotions; sizing for the mean causes daily peak outages.
- **Misconception:** A 90% cache hit rate means PostgreSQL only needs 10% of peak capacity. **Reality:** A cold cache or Redis outage drops hits to 0% and multiplies database reads by 10x; without replica headroom, coalescing, or rate limits, storage collapses too.
- **Edge case:** Deploying across only two availability zones. Six apps across 2 AZs lose 50% of capacity in one zone outage, forcing 50% idle headroom; spreading across 3 AZs cuts single-zone loss to 33%.
- **Edge case:** Going multi-region active-active too early. One multi-AZ region plus a global CDN serves millions cleanly with simple price consistency; multi-region writes add cross-region latency, conflict resolution, and harder failover.

## Explaining it in an interview

Present a clear funnel from audience to architecture: "I never size from registered accounts. I start with DAU, reads per user per day, and a peak multiplier—for example, one million DAU at 20 reads/day is about 231 average reads/s and 1,157 reads/s at a 5x peak. Next, I split traffic by path: versioned images flow from object storage through a CDN off the app tier, JSON reads hit stateless apps backed by Redis and PostgreSQL read replicas, and seller price updates go to the authoritative primary. I size each tier with failure headroom—at least N+1 on apps across three AZs to protect p99 latency during a zone loss—and trace app, Redis, and zone failures explicitly."

### Likely follow-up questions

- **Q:** What happens if Redis goes offline at peak? **A:** Database read load can jump 10x if misses fall through unchecked. I use short cache timeouts, request coalescing for hot keys, read replicas, and rate limits until the cache warms up.
- **Q:** How does a 10-minute flash sale change your plan? **A:** Autoscaling lags behind 20x spikes, so I pre-scale apps ahead of time, cache public pages at the CDN with short TTLs, isolate checkout writes, and shed non-essential features like recommendations first.
- **Q:** When should you expand from one multi-AZ region to multiple regions? **A:** Stay in one multi-AZ region plus a CDN while latency and recovery targets hold; add regional read replicas or caches only when cross-continent RTT visibly hurts shoppers or compliance requires regional failover, keeping price writes on one primary unless multi-primary complexity is warranted.
- **Q:** Why watch p99 tail latency instead of average latency? **A:** Queuing spikes the slowest 1% long before averages rise, and because one product page triggers multiple backend calls, bad p99 degrades many shoppers' visits.
