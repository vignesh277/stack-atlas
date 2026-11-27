## The problem in plain words

Imagine checking your coat at a restaurant with two cloakroom counters, Counter A and Counter B. Counter A writes your name on a private notepad in its own drawer. When you walk up to Counter B later, Counter B has never heard of you—and if Counter A closes early, every record in that drawer vanishes.

An online shop hits the same wall once a load balancer sits in front of App server A and App server B. A shopper signs in on App A and browses `GET /products/42` or edits a saved cart. If App A keeps that login only in local RAM, the next round-robin request lands on App B with an unrecognized cookie. App B replies `401 Unauthorized` and logs the shopper out mid-visit.

Even pinning shoppers to one host fails during real operations: any rolling deployment, patch, or crash on App A destroys its local sessions. Making application servers **stateless** moves cross-request state into a shared store every healthy instance can read. You can trace this in the explorer below and test both modes in the simulation further down.

## Key terms

- **Stateless server** — An application server that holds no durable or cross-request user state locally, so any healthy instance can serve any request identically.
- **Session** — A server-side record of an authenticated visit holding a user ID, permissions, and expiry timestamp.
- **Session store** — A shared network store such as Redis or PostgreSQL where every app server reads and writes sessions.
- **Session affinity (sticky sessions)** — A load balancer rule routing repeat requests from one client back to the same backend instance via a cookie or IP hash.
- **Expiry (TTL)** — The timestamp or duration after which a session record becomes invalid and requires a fresh login.
- **Signed self-contained token (JWT)** — A cryptographically signed payload carried by the client so any server verifies identity locally, trading away instant revocation.

## How it works, step by step

### What stateless actually means

"Stateless" does not mean an app server holds zero bytes in RAM. While serving `GET /products/42`, an instance uses temporary memory for parsed headers, local variables, a PostgreSQL connection pool, and read-only startup config.

Stateless means **no state needed by a later request lives only on one app server**. Once App A sends its response, you can power off App A and the shopper's next request succeeds on App B. Per-request memory dies with the request; cross-request state belongs in a shared tier whose lifetime matches the requirement.

### The shared-session request lifecycle

Every app server connects to the same shared session store over the private network:

1. The shopper submits credentials, and the load balancer routes login to App A.
2. App A verifies the password against PostgreSQL and generates an unpredictable, cryptographically random session ID (at least 128 bits, never a sequential number or user ID).
3. App A writes `(user_id, role, expires_at)` into the shared session store with an explicit expiry time.
4. App A returns a `Set-Cookie` header carrying only the opaque ID, marked `Secure`, `HttpOnly`, and `SameSite=Lax`.
5. On the next request (`GET /products/42`), the browser sends that cookie and the load balancer routes the request to App B.
6. App B queries the session store with a tight timeout (such as 8 ms in the explorer below), verifies `now < expires_at` and role permissions, reads PostgreSQL, and returns `200 OK`.

```
Set-Cookie: sid=9f3a8c...; Path=/; HttpOnly; Secure; SameSite=Lax

record = session_store.get(cookie["sid"], timeout_ms=8)
if record is None or now >= record.expires_at:
    return 401
authorize(record.role, request)
```

Each cookie flag blocks a specific risk. `Secure` prevents plain-HTTP transmission, `HttpOnly` blocks JavaScript access during XSS bugs, and `SameSite` curbs cross-site request forgery. Keep cookies and credentials out of access logs so log readers cannot hijack sessions.

> A stateless compute tier does not eliminate state; it moves state to a dedicated store so compute machines stay cheap and replaceable.

### Comparing the three session designs

- **Local memory + session affinity** — Skips the network lookup, but crashes or rolling restarts still log pinned users out, and shoppers sharing an office NAT IP can overload one server.
- **Shared session store** — Makes app servers interchangeable, simplifies autoscaling down, and revokes compromised logins instantly by deleting one key. The cost is a per-request network lookup and a new availability dependency.
- **Signed tokens (JWTs)** — Any server verifies the signature in CPU without querying a store. The trade-off is revocation: stolen tokens stay valid until expiry unless lifetimes are very short or paired with a revocation store.

### Failing safely when the session store is down

Try turning off the store in the simulation further down. Protected actions like editing a price (`PUT /products/42`) cannot confirm permissions, so they must **fail closed** with `503 Service Unavailable`. Public reads (`GET /products/42`) need no login to show public prices, so they can **fail open** to an anonymous catalog view until the store recovers.

## Worked example

First, check how fast local sessions fail without shared state or affinity. Under uniform routing across `n` healthy apps, the probability a request returns to the login host App A is `100 / n` percent (the formula in this lesson's assessment dial):

- At `n = 2` apps, `50%` of requests hit App A; at `n = 4`, only `25%` do (`75%` fail with `401`).
- Across 5 consecutive page loads on 4 servers, the chance all 5 hit App A is `(1/4)^5 = 1 / 1,024`, under `0.1%`.

Now size a shared Redis session store for `1,200` authenticated reads/s across `6` stateless apps plus `50` logins/s:

- **Throughput**: `1,200 + 50 = 1,250` ops/s, easily within one modest Redis node's tens-of-thousands-per-second limit.
- **Latency**: In the explorer's timings, Redis adds `1 ms` out and `1 ms` back (`2 ms`) ahead of a `12 ms` PostgreSQL read and `2 ms` of LB and app hops—moving server time from `16 ms` to `18 ms`.
- **Memory**: For `200,000` active shoppers at ~`400 bytes` per entry (JSON plus Redis key overhead), total RAM is `200,000 × 400 bytes = 80 MB`.

| Design | Survives app crash | Rolling deploy | Per-request lookup | Instant revocation |
|---|---|---|---|---|
| Local memory (no affinity) | No | Immediate logouts | None | Local only |
| Local memory + affinity | No | Draining or logouts | None | Local only |
| Shared session store | Yes | Zero session loss | 1 read (~1–2 ms) | Delete 1 key |
| Signed JWT (no store) | Yes | Zero session loss | None (CPU check) | Hard before expiry |

## How real systems do it

- **Redis**: Teams write sessions via `SET session:id payload EX seconds` for automatic expiry. Keep sessions on a separate Redis instance from general caching—or use `maxmemory-policy noeviction` with alerts—so catalog cache churn never evicts live logins, and run Sentinel or Cluster for failover.
- **PostgreSQL**: Frameworks like Django (`django.contrib.sessions.backends.db`) and Rails can store sessions in a database table. At modest load, an indexed lookup takes roughly 1 ms and avoids extra infrastructure, provided a scheduled job prunes expired rows.
- **AWS ALB and NGINX**: Legacy stateful apps sometimes enable ALB's `AWSALB` cookie or NGINX `ip_hash` while migrating to a shared store. Operators avoid treating stickiness as durable because unhealthy-host replacement still drops pinned sessions.
- **OAuth 2.0 / OIDC (Auth0, Okta, Cognito)**: Many platforms combine short-lived JWT access tokens (5–15 minutes) for fast stateless API reads with longer-lived revocable refresh tokens stored in Redis or a database.

## Edge cases and misconceptions

- **Misconception:** Stateless servers cannot use RAM or local caches. **Reality:** Stateless forbids per-server user state required by future requests; connection pools, read-only config, and rebuildable short-lived caches are fine.
- **Misconception:** Sticky sessions solve horizontal scaling without a session store. **Reality:** Affinity masks bugs during calm traffic, but crashes, scale-in events, deploys, and shared corporate NAT IPs still break sessions or skew traffic.
- **Edge case:** Exact-expiry boundary and clock skew. In the Python exercise at the end, a session expiring at `15` is valid at `now = 14` and invalid at `now = 15` (`now < expires`). Sync clocks with NTP and prefer store-enforced TTLs.
- **Edge case:** Session fixation. Keeping the same session ID from an anonymous cart after login lets an attacker who planted that cookie hijack the account; always rotate the ID on login or privilege change.
- **Edge case:** Sliding vs. absolute expiration. Extending TTL on every click keeps active shoppers logged in, but without an absolute cap a stolen cookie can live forever and every read triggers a write; refresh only past half the window and enforce a hard max lifetime.
- **Edge case:** Hidden local state. Uploaded images on local disk, in-memory rate limiters, and local cron jobs also break across multiple instances; move them to object storage, Redis, or a coordinated scheduler.

## Explaining it in an interview

To scale an application tier horizontally and deploy without interrupting shoppers, every healthy instance behind the load balancer must be interchangeable. Local in-memory sessions break as soon as round-robin picks another host or an instance restarts, and sticky sessions fail on crashes and deployments. Instead, I keep app servers stateless and store sessions in a replicated Redis store under a cryptographically random ID inside a `Secure`, `HttpOnly`, `SameSite` cookie, with bounded lookup timeouts and explicit TTLs. During a session-store outage, protected operations like price edits fail closed with `503`, while public catalog reads degrade safely to anonymous browsing.

### Likely follow-up questions

- **Q:** Why choose a Redis session store over stateless JWTs? **A:** A shared store gives instant revocation by deleting one key and keeps cookies small. JWTs skip the store hop at high scale, but revoking stolen tokens before expiry requires short lifetimes plus revocable refresh tokens or a shared denylist.
- **Q:** Doesn't a shared session store create a single point of failure? **A:** Only if un-replicated. Replicating across availability zones with automated failover and tight timeouts concentrates availability engineering in one specialized tier while keeping compute disposable.
- **Q:** What happens to an in-flight request when App A crashes? **A:** That in-flight request fails and times out; statelessness does not save an executing CPU stack. Its value is that the client's retry lands on App B and finds the session intact.
- **Q:** What other hidden local state breaks stateless scaling? **A:** Local file uploads (move to object storage), in-memory shopping carts (move to a shared store), and per-instance rate-limit counters (move to Redis).
