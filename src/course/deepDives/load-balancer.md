## The problem in plain words

Picture a supermarket with one open checkout lane. While the store is quiet, shoppers pay quickly. The moment that register jams or a holiday rush arrives, the whole line stalls. Opening a second register only helps if someone at the front directs shoppers to an open cashier.

Your online shop faces the same limit once you outgrow one application server. Even after moving PostgreSQL to its own host, one catalog app handles every `GET /products/42` request. Restarting that process for a deployment — or losing power on the host — causes connection timeouts for every shopper. Adding App server B does not solve it alone, because browsers call one address and DNS caches pin them to a dead IP for minutes.

A **load balancer** gives your shop one stable public entry point. Shoppers connect to the balancer, which forwards each request to a healthy backend. You can add servers, drain old ones during deployments, or replace crashed machines without changing clients.

## Key terms

- **Load balancer** — A network service at a stable entry point that accepts client traffic and distributes it across backend instances.
- **Upstream (backend target)** — An application instance behind the load balancer, such as App server A or App server B, that serves catalog requests.
- **Health probe** — A periodic automated check sent by the load balancer to each upstream to confirm it can serve traffic.
- **Round-robin** — A routing policy that rotates through healthy targets in order, assigning one request to each before wrapping around.
- **Weighted routing** — A policy that assigns each target a numeric weight matching its capacity so stronger hosts take more load.
- **Least-connections** — A dynamic policy that routes each new request to the healthy target with the fewest active connections.
- **Connection draining** — Stopping new requests to a target while letting in-flight requests finish before taking it offline.

## How it works, step by step

### Terminating and forwarding a request

In the HTTP model shown in the explorer below, the load balancer runs at **Layer 7** (the application layer) with two separate connections: one to the shopper and one to the upstream app server.

1. The browser resolves your domain to the load balancer's public IP and completes a TCP and TLS handshake with it.
2. The balancer decrypts the HTTPS request, reads `GET /products/42`, and applies path or header routing rules.
3. It sets trusted forwarding headers (`X-Forwarded-For` and `X-Forwarded-Proto`) so backend apps know the shopper's real IP and scheme without trusting spoofed client headers.
4. It picks a healthy target — say, App server A — and forwards the request over a private link, typically reusing a warm keep-alive connection.
5. App server A queries PostgreSQL for product 42 and returns JSON through the balancer to the browser.

Terminating TLS at Layer 7 centralizes certificates, enables URL-based routing, and pools upstream connections. By contrast, a **Layer 4** balancer forwards raw TCP packets by IP and port without decrypting TLS; it uses less CPU and adds lower latency, though it cannot inspect paths or split multiplexed HTTP/2 streams across backends.

### Choosing a target

- **Round-robin** advances a cursor through healthy nodes (A, B, A, B). It needs minimal state and works well when hosts have identical capacity and similar request costs.
- **Capacity-weighted routing** matches shares to hardware differences. If App 1 has half the capacity of App 2 and App 3, round-robin overloads App 1 while leaving the others underused; weighting balances utilization.
- **Least-connections** uses open request counts as a proxy for load, helping when fast `GET /products/42` reads mix with slow search queries. It depends on fresh load state and still cannot predict a new request's cost.

### Detecting failed targets with health probes

The balancer runs **active health probes**, sending a lightweight check such as `GET /health` on a fixed interval (for example, every 5 seconds) with a short timeout (such as 2 seconds). Evicting a host on one missed probe would let brief network jitter or a garbage-collection pause knock healthy servers out of rotation. Operators instead require an **unhealthy threshold** (such as 3 consecutive failures) before removal and a **healthy threshold** (such as 2 successes) before re-entry.

> Health is sampled, not instantaneous: a server can crash right after passing a probe and keep receiving doomed requests until the failure threshold trips.

You can see this sampling window in the explorer below when App server A stops before detection updates: in-flight requests and requests routed before removal time out. Many balancers add **passive health checks** (outlier detection), ejecting a target faster when live traffic triggers bursts of TCP resets or HTTP 5xx errors.

### Draining deployments and shared dependencies

During a planned release, you put App server A into **connection draining** mode. The balancer stops sending new requests to A immediately, waits up to a drain timeout (typically 30 to 60 seconds) for open requests to finish, and only then lets the process stop.

Remember what stays shared after adding two apps: both still query one PostgreSQL database, and a single load-balancer host becomes a single point of failure unless deployed redundantly across availability zones.

## Worked example

First, look at a mixed fleet in the simulation further down: 3 apps facing 200 req/s, where App 2 and App 3 sustain 80 req/s each and App 1 runs at half capacity (40 req/s). Total fleet capacity is `40 + 80 + 80 = 200 req/s`.

| Target | Capacity | Round-robin assigned | Round-robin served (rejected) | Weighted assigned | Weighted served (rejected) |
|---|---|---|---|---|---|
| App 1 | 40 req/s | 67 req/s | 40 (27 rejected) | 40 req/s | 40 (0 rejected) |
| App 2 | 80 req/s | 67 req/s | 67 (0 rejected) | 80 req/s | 80 (0 rejected) |
| App 3 | 80 req/s | 66 req/s | 66 (0 rejected) | 80 req/s | 80 (0 rejected) |
| **Total** | **200 req/s** | **200 req/s** | **173 (27 rejected)** | **200 req/s** | **200 (0 rejected)** |

Round-robin splits 200 req/s evenly (`67 / 67 / 66`), overflowing App 1 by 27 req/s (13.5% rejected) while App 2 and App 3 leave 27 req/s idle. Weighted routing assigns `40 / 80 / 80` and serves all 200 req/s. At 210 req/s, round-robin drops 30 req/s whereas weighted routing drops only the unavoidable 10 req/s over capacity.

Next, test failure detection and headroom from the lesson challenge: two apps each sustain 90 req/s under 150 req/s (75 req/s each), with 5-second probes and 3 failures required.

```
Detection window        = 3 failures x 5 s = 15 s
Requests hitting dead A = 75 req/s x 15 s = 1,125 failed requests
Surviving capacity (B)  = 90 req/s
Post-failover deficit   = 150 - 90 = 60 req/s still failing
```

Even after probes remove App A, App B alone cannot serve 150 req/s; surviving one failure requires 2 survivors (`180 req/s`), so 3 deployed instances. In the assessment dial below (80 req/s per server), serving 240 req/s after one failure requires 3 survivors, or 4 servers total. In the Python exercise at the end, you code the core round-robin step by filtering healthy servers and indexing `request_no % len(healthy)`.

## How real systems do it

- **NGINX** acts as a Layer 7 reverse proxy using `upstream` blocks with `weight`, `least_conn`, and `keepalive` backend pools. Passive health checks use `max_fails` and `fail_timeout`, and `proxy_next_upstream` retries safe reads like `GET /products/42` on another target.
- **HAProxy** supports Layer 4 (`mode tcp`) and Layer 7 (`mode http`), active HTTP checks (`option httpchk GET /health` with `inter`, `fall`, and `rise`), and graceful draining via its runtime socket (`set server ... state drain`).
- **AWS Elastic Load Balancing** offers **ALB** at Layer 7 (TLS termination, path routing, health thresholds, deregistration delay) and **NLB** at Layer 4 (ultra-low-latency TCP/UDP and static IPs), both managed redundantly across availability zones.
- **Envoy** combines active probes with passive **outlier detection** that ejects targets on 5xx spikes, **power of two choices** least-request routing, and **slow start** weight ramping for fresh nodes.

## Edge cases and misconceptions

- **Misconception:** Adding a load balancer removes all single points of failure. **Reality:** All apps still share PostgreSQL, and a single unmanaged balancer host is itself a single point of failure unless run redundantly.
- **Misconception:** Health checks prevent any user errors when an app crashes. **Reality:** Probes are sampled; in-flight requests and traffic routed during the detection window fail unless caught passively and retried safely.
- **Misconception:** A `/health` endpoint should query PostgreSQL to test the full stack. **Reality:** Deep checks turn a brief database blip into a total 503 blackout when every app fails its probe simultaneously. Keep load-balancer probes scoped to app liveness and readiness.
- **Edge case:** Multiplexed HTTP/2 or gRPC behind a Layer 4 balancer. Because L4 balances per TCP connection, one persistent connection pins all requests to one backend; use L7 to spread individual requests.
- **Edge case:** Cold-start flood under least-connections. A brand-new server has zero active connections, so least-connections dumps traffic onto it before caches warm unless slow-start ramping is enabled.

## Explaining it in an interview

A load balancer gives your application tier one stable entry point and spreads requests across healthy instances so no single host caps throughput or breaks the site during restarts. At Layer 7, it terminates TLS, manages trusted forwarding headers, and routes via round-robin, weighted, or least-connections policies. It evicts failed hosts with active probes and passive error detection, and drains connections during releases so active requests complete. Real availability also requires surviving headroom after a failure, shallow health checks that avoid fleet-wide 503s, and redundant balancer nodes across availability zones.

### Likely follow-up questions

- **Q:** When should you choose Layer 4 over Layer 7 load balancing? **A:** Choose Layer 4 for non-HTTP protocols, lowest latency, raw packet throughput, or TLS passthrough. Choose Layer 7 for URL or host routing, centralized TLS termination, header inspection, or per-request balancing over HTTP/2 and gRPC.
- **Q:** How do you prevent the load balancer from being a single point of failure? **A:** Run redundant balancer nodes across availability zones — using managed multi-AZ services like AWS ALB in the cloud, or BGP Anycast and active-passive virtual IP pairs (such as Keepalived/VRRP) on self-managed hosts.
- **Q:** Why can round-robin underperform when every backend is healthy? **A:** It assumes uniform capacity and request cost. Mixed hardware, CPU throttling, or slow search queries mixed with fast catalog reads can overload one host; weighted routing or least-connections with slow-start handles skew better.
