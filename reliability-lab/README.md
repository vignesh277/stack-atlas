# Build and operate a catalog API

Run a FastAPI service that reads products from PostgreSQL, caches them in Valkey and calls a simulated read-only enrichment dependency. Compare the effect of deadlines, one retry and bounded concurrency under the same offered load.

## Start and verify the service

Install Docker with the Compose plugin and allow the first build to fetch the base images and Python packages. Run these commands in the `reliability-lab` directory.

```sh
docker compose up -d --build --wait
curl -i http://127.0.0.1:8080/products/1
curl -i http://127.0.0.1:8080/products/1
```

The first request on a fresh cache reads PostgreSQL and should report `X-Cache: miss`. The second should report `X-Cache: hit`. Enrichment runs on both requests so warmed product data does not hide dependency problems. The schema seeds 100 immutable demo products. The service is bound to host loopback and uses a single API worker.

## Compare the five profiles

```sh
for profile in healthy slow deadline retry bounded; do
  LAB_PROFILE="$profile" docker compose up -d --wait api || break
  docker compose exec -T api python load.py --rps 180 --seconds 20 > "$profile.json" || break
done
```

The load driver warms each product before sampling. It schedules 180 requests per second independently of response completion, uses the same rotating 100 IDs, and reports missed generator slots. Each profile applies to the new API container. Repeat runs with the same input and rate. If the generator drops many slots, lower the rate for every profile or run the load client separately on the host after installing the dependencies into a virtual environment.

| Profile | Product enrichment response | Request protection |
|---|---|---|
| `healthy` | 20 ms per call | 2 s outer deadline and 1 s attempt timeout |
| `slow` | 40% take 350 ms and 20% fail the first attempt after 20 ms | Same budgets as healthy |
| `deadline` | Same injected faults | 180 ms outer deadline and 90 ms attempt timeout |
| `retry` | Same injected faults | Deadline profile plus at most one retry with 10–25 ms jitter |
| `bounded` | Same injected faults | Retry profile plus eight in-flight enrichment requests and zero queue slots |

The bucket depends on the product ID, so one logical request hitting a transient failure can succeed on its second attempt. A retry cannot speed up a persistently slow dependency. Enrichment slots are held across the backoff. A full pool returns `503` with `Retry-After` immediately, and the load driver sends no retries. The local sleep is cancellable. An actual service can continue work after the caller's deadline unless its API observes cancellation.

## Interpret the measurements

For each profile, record p95 across all sent requests, p95 for HTTP 200 responses, error percentage, successful throughput, `shed`, timeout and transient counts, reported attempts per sent request, cache outcomes, and generator drops. Compare `slow` → `deadline` → `retry` → `bounded` one control at a time.

Use an illustrative objective of p95 ≤ 200 ms for successful requests and at least 99% successful requests over the offered slots. Count dropped generator slots when evaluating the offered workload, and report them separately from service errors. A fast `503` can improve aggregate p95 while reducing successful throughput. For a profile that misses either goal, explain which behavior you would change and rerun. Keep cold-cache and warm-cache measurements separate.

## Make and review a change

1. Add an integration check that sends two requests for the same seeded product and verifies the first reads PostgreSQL and the second hits Valkey. Also stop `cache`, check it returns a valid product via PostgreSQL on `X-Cache: bypass`, and start the cache again with `docker compose start cache`.
2. Compare strict enrichment with a degraded response that returns product details and an explicit `enrichment_status` when enrichment is unavailable. Add a contract test and count degraded responses separately. Rebuild with `docker compose up -d --build --wait` and repeat the measurements at the same rate and fault mix.
3. Write an architecture decision record with context, the user-facing SLO, the choice, consequences and a revisit trigger. Compare keeping enrichment in a modular monolith, calling a separately deployed service, and computing optional enrichment asynchronously. Evaluate deployment independence, failure isolation, freshness and on-call cost. Cite a measured result and say what would change your decision.
4. Write a short runbook. When p95 or errors rise, check cache bypass, connection saturation, attempts and shed counts. Identify the change to roll back, confirm the running profile through `/health`, and repeat the healthy probe. Record recovery time and customer-visible impact.

For an airline chatbot, apply the same measurement to an optional model or middleware read such as suggestions or itinerary enrichment. Handle side effects such as booking confirmation separately, with durable request identity before any retry.

Stop the lab with `docker compose down`.

## Implementation references

- [FastAPI lifespan for shared resources](https://fastapi.tiangolo.com/advanced/events/)
- [Python asyncio timeouts](https://docs.python.org/3.13/library/asyncio-task.html#timeouts)
- [asyncpg connection pools](https://magicstack.github.io/asyncpg/current/usage.html#connection-pools)
- [Valkey SET with expiry](https://valkey.io/commands/set/)
- [Compose health checks and startup order](https://docs.docker.com/compose/how-tos/startup-order/)
