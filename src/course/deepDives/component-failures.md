## The problem in plain words

Picture a pharmacy counter with two clerks and one phone line to the warehouse. Clerk A calls to verify a price and gets put on hold. If clerk A refuses to hang up for ten minutes, that entire line freezes and shoppers crowd into clerk B's line until it collapses too. If every blocked shopper then redials the warehouse at the exact same second, a two-second phone glitch becomes a storewide shutdown.

Your online shop behaves the same way when a shopper loads `GET /products/42` or a seller updates a price. Even when the load balancer and both app servers are healthy, one slow dependency—Redis or PostgreSQL—pins sockets, worker threads, and database connection slots on every waiting request. Without timeouts, deadlines, and safe retry rules, a partial outage in one tier cascades into healthy tiers.

Handling component failures means deciding *before* an outage how long each hop may wait, what is safe to repeat, how to space retries, and which fallback preserves correctness.

## Key terms

- **Timeout** — The maximum time a caller waits for a single attempt to a dependency before cancelling it as failed.
- **Deadline** — The total end-to-end time budget for an entire request, shared across every downstream hop and retry.
- **Idempotency** — The property that repeating an operation produces the same final state as running it once, making retries safe.
- **Backoff** — A deliberate wait inserted between retries, typically doubling after each failure so a stressed service can recover.
- **Jitter** — Randomness added to each backoff wait so callers that failed together do not retry in one synchronized wave.
- **Retry budget** — A cap on retries per request and on the share of fleet traffic allowed to consist of retries.
- **Fallback** — A degraded response path used when a dependency fails, such as reading PostgreSQL when Redis times out.

## How it works, step by step

Reliable failure handling chains four decisions from the request edge down to storage.

### 1. Set an overall deadline and slice it per hop

Every catalog request starts with a caller deadline, such as 200 ms or 300 ms for a product read. Without one, a hung socket blocks a worker long after the browser gives up.

1. Assign one deadline at the entry point and pass the remaining time to every downstream call.
2. Set each dependency's per-attempt timeout strictly below the remaining deadline, reserving margin for a fallback or clean error reply.
3. Cancel in-flight work when the deadline expires so downstream services stop spending CPU on discarded answers.

In the explorer below, a short Redis timeout (8 ms) lets the app fall back to PostgreSQL quickly, whereas an unbounded wait on a down database stalls the request.

### 2. Separate retryable errors, final answers, and uncertain writes

Not every failure deserves a retry. Repeating the wrong error wastes latency or corrupts prices and payments.

1. Never retry definitive answers like HTTP 400 or HTTP 404; repeating them returns the same result.
2. Retry transient failures such as HTTP 503, connection resets, or timeouts *only* when repetition is safe.
3. Reads like `GET /products/42` do not mutate state, so bounded retries are safe.
4. Writes like a price update or checkout charge are ambiguous on timeout: the database may have committed just before the reply dropped.

> A timeout proves only that the caller stopped waiting; it never proves that the database failed to commit the write.

To make writes safely retryable, attach a durable **idempotency key** (for example `op-8f3c9a`). The server stores that key and committed result inside the same PostgreSQL transaction as the price update. If the caller retries with the same key after a timeout, PostgreSQL finds the record and replays the original outcome instead of applying the change twice. Without a key, the caller must query and reconcile state first.

### 3. Space retries with exponential backoff, jitter, and a budget

If a 100 ms blip drops 500 requests and all 500 retry immediately, the dependency takes a wall of duplicate traffic right as it recovers.

1. Use **exponential backoff** so consecutive waits grow (such as 25 ms, 50 ms, 100 ms) up to a cap.
2. Add **jitter** (such as full jitter, picking a random delay between 0 and the computed backoff) to break up synchronized waves.
3. Check the deadline before sleeping: only retry when `wait + next_attempt <= remaining_deadline`; otherwise fail fast.
4. Enforce a **fleet-wide retry budget** (often 10% to 20% of normal traffic) plus health probes or a circuit breaker that pauses calls during sustained outages.

```text
if status != 503 or retries_left == 0:
    return error
if backoff_wait + attempt_timeout > remaining_deadline:
    return error
sleep(backoff_wait)
send_retry()
```

### 4. Pick fallbacks that preserve correctness

When retries run out, match the fallback to the operation's correctness contract.

1. If an app server dies, health probes remove it from the load balancer; in-flight work may fail while fresh traffic shifts to healthy peers.
2. If Redis times out on a read, fall back to PostgreSQL inside a traffic cap or request coalescing so storage is not flooded.
3. If PostgreSQL is down, public browsing can serve slightly stale cached descriptions, while price updates or charges must fail cleanly or enter a durable queue with an explicit pending state.

Log a **correlation ID**, operation, dependency, elapsed time, fallback use, and duplicate suppression—never credentials or customer data—and rehearse failure paths under load.

## Worked example

Trace the simulation further down using its default settings: a `120 ms` outage, `50 ms` per-attempt timeout, up to `3` retries, `300 ms` caller deadline, backoff doubling from `25 ms` (without jitter in the lab model), and a `20 ms` healthy read.

| Attempt | Window (ms) | Backend at start | Outcome | Backoff after (ms) |
|---|---|---|---|---|
| Try 1 | 0–50 | Down (0 < 120) | Timeout | 25 |
| Try 2 | 75–125 | Down (75 < 120) | Timeout | 50 |
| Try 3 | 175–195 | Healthy (175 >= 120) | 200 OK | None |

Try 1 times out at 50 ms and sleeps 25 ms (`25 * 2^0`). Try 2 runs 75–125 ms, times out, and sleeps 50 ms (`25 * 2^1`). Try 3 starts at 175 ms—after recovery—finishes in 20 ms at 195 ms, and returns `200 OK`.

Now test a `200 ms` deadline needing two bounded attempts, backoff, and error margin. Two `80 ms` attempts plus `20 ms` backoff take `180 ms`, leaving `20 ms` to return HTTP 503. If Try 1 instead uses `190 ms`, only `10 ms` remain and `wait + attempt > remaining`, so the caller must fail fast. You implement this check in the Python exercise at the end.

Finally, calculate worst-case retry amplification. If `80 req/s` hit a failing dependency and every request consumes `r` retries, load reaches `80 * (1 + r)` calls/s:

```text
r = 0 retries ->  80 calls/s
r = 1 retry   -> 160 calls/s
r = 2 retries -> 240 calls/s
r = 3 retries -> 320 calls/s
```

If the dependency sustains at most `160 calls/s` while recovering, allowing more than `1` retry prevents recovery unless a retry budget caps retries.

## How real systems do it

- **gRPC** propagates an end-to-end deadline via the `grpc-timeout` header across every hop, cancelling both client and server contexts on expiry so downstream queries abort promptly.
- **Envoy Proxy** enforces route `timeout` and `per_try_timeout`, retries only selected failures (`5xx`, `reset`, `connect-failure`), and caps retries with `retry_budgets` (often 20% of active requests) alongside outlier detection.
- **Stripe API** uses a client-supplied `Idempotency-Key` header on mutating endpoints, persisting the key and response atomically so retries after a timeout replay the original result instead of double-charging.
- **PostgreSQL** supports `statement_timeout` and `lock_timeout` per session or transaction so slow queries or blocked locks release connections promptly.
- **AWS SDKs** pair exponential backoff with full jitter and a client-side token bucket retry quota that throttles retries automatically as error rates rise.

## Edge cases and misconceptions

- **Misconception:** A request timeout proves the database rolled back the write. **Reality:** A timeout only means the reply arrived too late; the commit may have succeeded, so blindly retrying a non-idempotent write can double-charge or apply a delta twice.
- **Misconception:** Retrying at every layer boosts reliability. **Reality:** Stacked retries multiply—2 retries each at browser, gateway, and app turn one slow query into `3 * 3 * 3 = 27` attempts and cause a retry storm.
- **Misconception:** Exponential backoff alone prevents traffic spikes. **Reality:** Without jitter, callers that fail together wake up together in lockstep waves at 25 ms, 75 ms, and 175 ms.
- **Edge case:** Unrestricted cache fallback during a Redis outage. Falling back to PostgreSQL works for isolated misses, but routing 100% of peak reads to storage during a cache outage can take down the database unless you coalesce requests and cap fallback rate.
- **Edge case:** Concurrent duplicate writes with the same idempotency key. If a retry arrives while the first transaction is still running, the server must return HTTP 409 or wait briefly inside the deadline rather than running both transactions side by side.

## Explaining it in an interview

Frame failure handling around containment and correctness: "Every incoming request gets one end-to-end deadline propagated across hops, with per-attempt timeouts strictly shorter than the remaining budget so slow dependencies cannot exhaust threads or connection pools. I only retry transient errors like HTTP 503 or timeouts—never 4xx answers—and only when idempotent: naturally for `GET /products/42`, and via a durable client-supplied idempotency key committed in the same PostgreSQL transaction for price updates or checkout. Retries live at one layer, use exponential backoff with full jitter, verify `wait + next_attempt <= remaining_deadline`, and respect a fleet-wide retry budget. Fallbacks match correctness: browsing can serve bounded fallback or slightly stale cache copy, while authoritative writes fail cleanly or queue with an explicit pending state."

### Likely follow-up questions

- **Q:** Which layer in a multi-tier stack should own retries? **A:** Retry at the single layer closest to the failing hop that knows whether the operation is idempotent, and disable blind retries elsewhere so attempts never multiply across tiers.
- **Q:** How do you choose a per-attempt timeout? **A:** Measure real p99 and p99.9 latency, set the timeout comfortably above normal tail latency so healthy slow calls survive, and keep it short enough to leave room for a retry or error reply within the caller's deadline.
- **Q:** When do you add a circuit breaker alongside retries? **A:** Retries absorb brief blips; a circuit breaker opens during sustained outages to fail fast, protect connection pools, and let the dependency recover before probing it gradually.
- **Q:** What if a seller retries with an idempotency key after the database committed and crashed? **A:** Because the key and price change commit atomically, once PostgreSQL recovers or fails over to a synchronous replica, the retry finds the stored key and returns the original success.
