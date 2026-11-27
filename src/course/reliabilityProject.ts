import { code, dial } from "./unit.ts";
import { worked } from "./worked.ts";

export const reliabilityProject = worked({
  slug: "catalog-reliability-project",
  title: "Build and operate · Catalog reliability lab",
  overview: "Run a FastAPI catalog backed by PostgreSQL and Valkey. Inject a slow optional enrichment call, load-test the service at a fixed offered rate, and measure the effects of a deadline, a bounded retry and backpressure.",
  why: "A dependency incident can lengthen queues and amplify work. Each protection changes something observable, including the mix of successes, timeouts and fast refusals.",
  inside: "FastAPI reads product details from a short-lived cache or PostgreSQL before calling a simulated enrichment dependency. Each request has an overall budget. Attempt timeouts and backoff spend that budget. The bounded profile allows eight concurrent enrichment requests with zero queue slots. Requests beyond the cap get a retryable refusal.",
  operate: "Warm the same keys and replay the same offered traffic for every profile. Report successful p95, all-response p95, HTTP status counts, shed, attempts, cache outcomes and load-generator drops. Decide whether optional enrichment should degrade gracefully and document the change with an architecture decision record.",
  failure: "A retry can recover a transient failure, but retrying persistently slow requests keeps the pool occupied longer. An apparent improvement in p95 can come from dropping work quickly. Compare successful throughput and error rate with the latency result.",
  trade: "Shorter deadlines conserve work but can abandon successful slow operations. A larger pool admits more work while increasing the load on the dependency. A separately deployed enrichment service isolates releases but introduces a network failure boundary.",
  terms: ["Offered load", "p95", "Deadline", "Load shedding"],
  goals: ["Run and probe a real API with PostgreSQL and Valkey", "Measure the effect of one control at a time", "Write an architecture decision and recovery runbook"],
  actors: ["Load driver", "FastAPI", "Valkey / PostgreSQL", "Enrichment"],
  normal: [[0, 1, "GET /products/1", "The load driver starts measuring from the scheduled arrival."], [1, 2, "Read product", "Fetch cache-aside metadata and continue to enrichment."], [1, 3, "Enrich", "Reserve a slot when the configured profile has a cap."], [1, 0, "200", "Return product details and diagnostic headers."]],
  variation: "Bounded pool is full",
  alternate: [[0, 1, "GET", "Existing requests occupy all eight enrichment permits."], [1, 2, "Read product", "The base product can still be read."], [1, 0, "503 + Retry-After", "Shed the new enrichment request without joining a queue."]],
  experiment: dial("Enrichment permits", "slots", 1, 24, 8, "Service throughput ceiling", "req/s", (slots) => 10 * slots, "Each admitted request occupies one permit for exactly 100 ms. Ignore retries, queueing, client timeouts, and other bottlenecks. Use the downloadable lab to measure the variable-latency case.", 10, "at least", 120, "Compare the estimated ceiling with the offered rate and predict the customer-visible result when arrivals exceed capacity."),
  quiz: ["Overall p95 falls after admission is capped and HTTP 503s rise. What should you compare next?", ["Only the size of the container image", "Successful p95, successful throughput and the proportion of failures", "Average deployment duration"], 1, "Fast failures can make aggregate p95 look favorable while fewer customers get a result."],
  exercise: code("Calculate nearest-rank p95", "Given a list of completed request latencies in milliseconds, return the nearest-rank p95. Empty input returns None. Do not modify the input.", "p95(latencies)", "if not latencies:\n    return None\nrank = (95 * len(latencies) + 99) // 100\nreturn sorted(latencies)[rank - 1]", [["p95([20,5,9])", "20"], ["p95(list(range(1,21)))", "19"], ["p95([])", "None"]], "The nearest rank is the ceiling of 95% of the sample count. Convert the one-based rank to a Python index."),
  challenge: "Submit the five measurement files, one decision record, a rollback runbook and one regression test for your degraded-response behavior. Explain whether the result meets both latency and error objectives.",
  summary: "Judge resilience using tail latency, successful throughput and errors together under a fixed offered workload.",
  supplement: ["FastAPI · Lifespan events", "https://fastapi.tiangolo.com/advanced/events/"],
});
