## The problem in plain words

A large office building has a reception desk, a staff directory and a mail room. Visitors don't wander the corridors looking for someone; reception checks who they are and phones the right floor. The directory is updated when people move desks. Common packages, like the daily newspaper, wait in a rack by the door so nobody walks upstairs for them.

The catalog has grown into the same shape. Catalog instances start and stop many times a day as deploys roll out and autoscaling reacts to traffic, so their IP addresses keep changing. Shoppers in Mumbai, Frankfurt and São Paulo all load the same product images, and sending each of those requests across an ocean to one origin wastes 150–250 ms and a great deal of bandwidth. Every service also needs the same checks: TLS, authentication, rate limits and request IDs.

Three components solve these problems. **Service discovery** is the staff directory: it tracks which instances are alive right now. The **API gateway** is reception: one entry point that applies the shared rules. The **CDN** is the rack by the door: copies of popular responses kept close to shoppers. The trace explorer below follows a request through all three, and the simulation shows how much traffic the CDN keeps away from your servers.

## Key terms

- **Service registry** — A small, highly available database of service instances and their health, such as Consul, etcd or Kubernetes endpoints.
- **Heartbeat and TTL** — A periodic "I'm alive" message from each instance. If none arrives within the TTL, the registry removes the instance.
- **API gateway** — The single public entry point that terminates TLS, authenticates callers, enforces rate limits and routes requests to services.
- **CDN (content delivery network)** — Servers in many locations (edges) that cache responses close to users.
- **Cache key** — What the CDN uses to decide whether two requests are "the same": usually the URL plus any headers listed in `Vary`.
- **Origin shield** — An extra cache layer between the edges and the origin, so many edge misses become one origin request.
- **Hit ratio** — The share of requests the CDN answers without contacting the origin.

## How it works, step by step

### 1. Instances register and renew

When a catalog instance starts, it registers its address and port with the registry, for example `catalog → 10.0.3.17:8080`. It then sends a heartbeat every few seconds, or the registry actively probes a health endpoint. If heartbeats stop for longer than the TTL (say 15–30 seconds), the registry marks the instance unhealthy and removes it.

During a graceful shutdown, the instance should deregister *first*, wait for in-flight requests to finish, and only then exit. Otherwise the registry keeps advertising an instance that is already gone.

### 2. Callers resolve the healthy set

There are two common patterns:

1. **Server-side discovery.** The caller sends traffic to a stable name or load balancer, which looks up healthy instances and picks one. Kubernetes Services and cloud load balancers work this way.
2. **Client-side discovery.** The caller asks the registry for the instance list, caches it, and load-balances itself. This saves a hop but puts discovery logic in every client library.

A service mesh such as Envoy or Linkerd is a variation of client-side discovery where a sidecar proxy does the work so application code doesn't have to.

### 3. The gateway applies cross-cutting rules once

Every public request enters through the gateway, which:

1. Terminates TLS and checks the certificate chain.
2. Validates the caller's token and attaches identity headers.
3. Applies per-tenant rate limits (the token bucket from the networking module).
4. Assigns a `request_id` and starts a trace.
5. Routes by path: `/api/products/*` to the catalog, `/api/orders/*` to orders.

Keep business logic out of the gateway. Once pricing rules live there, every catalog change becomes a gateway deploy and the gateway becomes the team bottleneck.

### 4. The CDN answers cacheable requests at the edge

A request for `/img/42.v7.webp` reaches the nearest edge. If the edge has a fresh copy, it answers in a few milliseconds. On a miss, it asks the origin shield, and only if the shield also misses does the request reach your servers.

Freshness is controlled with response headers:

```
Cache-Control: public, max-age=60, s-maxage=86400, stale-while-revalidate=30
```

`max-age` applies to browsers and `s-maxage` overrides it for shared caches like the CDN. `stale-while-revalidate` lets the edge serve a slightly stale copy while it fetches a fresh one in the background, so no shopper waits on the refresh. For personalised responses, send `Cache-Control: private` so shared caches never store them.

### 5. Version URLs instead of purging

Purging a URL across hundreds of edges takes time and can fail. A cleaner approach is to put a version in the URL (`42.v7.webp` becomes `42.v8.webp` when the image changes). The new URL is a new cache key, so old copies simply stop being requested and age out.

## Worked example

The shop serves 20,000 image and page requests per second worldwide, and each origin instance can handle about 1,000 requests per second.

| Edge hit ratio | Origin requests/s | Origin instances needed |
|---|---|---|
| 0% | 20,000 | 20 |
| 60% | 8,000 | 8 |
| 90% | 2,000 | 2 |
| 95% | 1,000 | 1 |
| 99% | 200 | 1 |

The calculation is `origin = 20,000 × (1 − hit ratio)`. Going from 90% to 99% looks like a small change but cuts origin traffic by a factor of ten. The simulation further down uses this model; find the hit ratio that keeps the origin at or below 2,000 requests per second.

Now add a new product image that 40 edges request in the same second. Without a shield, the origin sees 40 identical requests. With a shield, the 40 edge misses become 40 shield lookups, the shield misses once, and the origin sees one request.

Discovery has its own arithmetic. If an instance crashes 1 second after its last heartbeat and the TTL is 30 seconds, it stays routable for up to 29 more seconds. At 500 requests per second spread over 10 instances, that is about 50 requests per second sent to a dead host, which is why the gateway must also retry on connection failures and why short TTLs and active health checks matter.

## How real systems do it

- **Kubernetes**: Readiness probes decide whether a pod's IP appears in a Service's endpoints, and kube-proxy or the CNI routes the Service's virtual IP to ready pods only. A `preStop` hook can delay shutdown so endpoints update first.
- **Consul**: Agents register services with HTTP, TCP or TTL health checks, and clients query healthy instances through DNS or the HTTP API.
- **Envoy**: A widely used proxy for gateways and service meshes. It learns endpoints dynamically and supports outlier detection, which ejects hosts that keep returning errors.
- **AWS API Gateway, Kong and NGINX**: Common gateway choices offering authentication plugins, rate limiting and path-based routing.
- **CloudFront, Fastly and Cloudflare**: CDNs that honour `Cache-Control` and `s-maxage`. CloudFront offers Origin Shield, and Fastly supports shielding and instant purges by surrogate key.

## Edge cases and misconceptions

- **Misconception:** A CDN is only for images and scripts. **Reality:** Public JSON responses, such as product details for anonymous shoppers, can be cached for seconds and still remove most origin load during a sale.
- **Edge case:** A response that varies by cookie is cached without `Vary` or `private`. The edge then serves one shopper's basket to the next shopper. This is a data leak, not just a staleness bug.
- **Misconception:** The registry knows instantly when an instance dies. **Reality:** It knows only after the TTL or a failed probe. Callers still need timeouts and retries.
- **Edge case:** Many instances restart at once and all re-register together, briefly overloading the registry. Add jitter to start-up and heartbeat intervals.
- **Misconception:** The gateway is a single point of failure. **Reality:** It is a single *logical* entry point, deployed as several stateless instances behind DNS or an anycast load balancer, with its own SLO.

## Explaining it in an interview

Instances register with a registry and renew a heartbeat. The gateway or a sidecar resolves only healthy instances and retries elsewhere on connection failure, since the registry learns about crashes only after a TTL. All public traffic enters through a horizontally scaled gateway that terminates TLS, authenticates, rate-limits, assigns request IDs and routes by path, with no business logic in it. In front of that sits a CDN with an origin shield: images use versioned URLs and long `s-maxage`, anonymous product JSON gets a short TTL with `stale-while-revalidate`, and anything personalised is marked `private`. I would size the origin from the expected miss rate, not total traffic.

### Likely follow-up questions

- **Q:** How do you deploy without errors while instances are removed? **A:** Mark the instance not ready, wait for the registry and load balancers to drop it, drain in-flight requests, then stop it.
- **Q:** How do you invalidate a wrong price cached at the edge? **A:** Keep JSON TTLs short, purge by surrogate key for emergencies, and never cache checkout prices at the edge.
- **Q:** Why not put rate limiting in each service? **A:** Services still need limits for their own protection, but the gateway can reject abusive traffic before it uses any service capacity and applies one tenant budget across all routes.
- **Q:** What happens if the registry is down? **A:** Clients keep using their last known instance list and keep running; only changes stop propagating. That is why registries run as replicated clusters.
