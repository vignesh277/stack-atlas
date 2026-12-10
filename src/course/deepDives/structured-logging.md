## The problem in plain words

A ship's logbook is useful because every entry follows the same pattern: time, position, heading, weather, who was on watch. A captain can flip to any hour and compare it with any other. If every officer wrote free-form notes in their own style, the log would still contain the facts, but finding "every time the wind exceeded 40 knots" would mean reading the whole book.

The catalog's checkout failed for one shopper ten minutes ago. The metrics dashboard shows a small rise in errors, but metrics deliberately drop details like user and request IDs. The distributed trace for that request wasn't sampled. The only remaining evidence is the logs, and today they are lines like `ERROR checkout failed for user 8812!!`, scattered across 40 instances in slightly different formats.

**Structured logging** treats each log entry as an event with named fields instead of a sentence. Combined with correlation IDs that link logs to traces and requests, and a pipeline that ships, redacts and stores them, logs become the place you go for the details that metrics and traces leave out. The trace explorer below follows an event through that pipeline, and the simulation shows how quickly log volume becomes a cost problem.

## Key terms

- **Structured log** — A log entry written as key-value fields, usually JSON, rather than free text.
- **Correlation ID** — An identifier shared by every log line, span and response for one request, such as `request_id` or `trace_id`.
- **Log level** — The severity of an event: `DEBUG`, `INFO`, `WARN`, `ERROR`.
- **Log agent** — A process on each host that reads logs and ships them to a central pipeline, such as Fluent Bit, Vector or the OpenTelemetry Collector.
- **Redaction** — Removing or masking sensitive values, such as card numbers or tokens, before logs are stored.
- **Sampling** — Keeping only a fraction of some log events, usually routine successes, to control volume.
- **Retention tier** — How long logs are kept and where: fast, searchable storage for recent days, cheaper storage for older data.

## How it works, step by step

### 1. Write events, not sentences

Instead of `"User 8812 failed checkout: card declined after 1834ms"`, emit:

```
{"ts":"2026-12-10T17:02:11.418Z","level":"warn","service":"checkout",
 "route":"POST /orders","request_id":"r-5f1c","trace_id":"4bf92f35...",
 "tenant":"shop-eu","outcome":"payment_declined","duration_ms":1834}
```

Every field has a stable name and type, so the log store can index it and you can ask precise questions: "all `payment_declined` events for `shop-eu` with `duration_ms` over 1,000 in the last hour". Use the route **template** (`POST /orders`), not the raw path with IDs in it, so events group together.

Log one event per meaningful action: a request finishing, a retry, a state change, a dependency failure. A single summary line per request, sometimes called a *canonical log line*, carrying all the request's key facts is often more useful than twenty fragments.

### 2. Correlate everything

Generate a `request_id` at the gateway, or reuse the `trace_id` from OpenTelemetry, and attach it to every log event, outgoing call and error response. A shopper's support ticket quoting `r-5f1c` then leads straight to every line that request produced, across every service, and from a slow trace you can jump to its logs.

Most logging libraries support a context object so the ID is added automatically rather than passed to every call by hand.

### 3. Never block the request path

Writing logs synchronously to disk or over the network makes request latency depend on the logging system. Instead:

1. The application writes events into a bounded in-memory buffer.
2. A background thread flushes the buffer to standard output or a local file.
3. If the buffer is full, the logger drops new events and increments a `logs_dropped_total` counter, rather than making the request wait.

Losing a few log lines during an overload is better than turning a logging problem into an outage.

### 4. Ship, process and store

A **log agent** on each host tails the output, batches and compresses events, and sends them to a **pipeline**. The pipeline:

1. Parses events and checks them against the expected schema.
2. Redacts sensitive fields that slipped through.
3. Samples routine events, for example keeping 10% of successful requests but 100% of warnings and errors.
4. Routes events to storage tiers: recent days in an indexed store for fast search, older data compressed in object storage for rare investigations and compliance.

### 5. Keep secrets out

Logs are read by many people and kept for a long time, so treat them as a place secrets must never reach. Don't log full request bodies, authorisation headers, card numbers, passwords or session tokens. Redact at the source with an allow-list of fields that may be logged, and use the pipeline's redaction as a second line of defence. The Python exercise at the end has you write that redaction step.

## Worked example

The catalog serves 2,000 requests per second, and each log line averages 400 bytes.

Daily ingest with *x* lines per request is `2,000 × 86,400 × x × 400 bytes`:

| Lines per request | Daily ingest | 30-day hot storage |
|---|---|---|
| 1 | 69 GB | 2.1 TB |
| 5 | 346 GB | 10.4 TB |
| 7 | 484 GB | 14.5 TB |
| 10 | 691 GB | 20.7 TB |
| 30 (debug left on) | 2,074 GB | 62.2 TB |

The simulation further down uses this model; find how many lines per request keep daily ingest at or below 500 GB (7 lines).

Now apply sampling. Suppose 99% of requests succeed and you keep 1 canonical line per successful request at 10% sampling, and 10 lines for every failed request:

- Successes: `2,000 × 0.99 × 0.10 × 1 = 198` lines/s.
- Failures: `2,000 × 0.01 × 10 = 200` lines/s.
- Total: about 398 lines/s, or `398 × 86,400 × 400 B ≈ 13.8 GB` per day.

That is about 50 times less than 10 unsampled lines per request, and every failure is still fully logged.

## How real systems do it

- **OpenTelemetry**: Defines a log data model with fields for trace and span IDs, so logs, traces and metrics can be correlated. The OpenTelemetry Collector can receive, process and export logs alongside other signals.
- **Fluent Bit and Vector**: Lightweight agents that tail files or container output, parse and transform events, buffer to disk during outages, and forward to many destinations.
- **Elasticsearch / OpenSearch**: Index log fields for full-text and structured search, with index lifecycle policies that move older indexes to cheaper tiers and delete them on schedule.
- **Grafana Loki**: Indexes only a small set of labels and stores log content compressed in object storage, which keeps costs low but makes unindexed field searches slower.
- **Amazon CloudWatch Logs**: Offers per-log-group retention settings and Logs Insights queries over JSON fields.

## Edge cases and misconceptions

- **Misconception:** Logs, metrics and traces are interchangeable. **Reality:** Metrics are cheap aggregates for alerting, traces show where time went in one request, and logs hold detailed, high-cardinality facts. You need all three.
- **Edge case:** A multi-line stack trace is split into 40 separate log events. Log exceptions as a single structured field, or configure the agent's multi-line parser.
- **Edge case:** An incident triggers a flood of identical errors that overwhelms the pipeline exactly when you need it. Rate-limit repeated messages and count the suppressed ones.
- **Misconception:** More logging is always safer. **Reality:** Unbounded logging costs money, slows searches and can create backpressure that hurts the application. Budget ingest per service like any other resource.
- **Edge case:** User IDs in logs may count as personal data under regulations such as GDPR. Set retention periods to match policy, and prefer pseudonymous IDs.

## Explaining it in an interview

I would have every service emit structured JSON events with a fixed schema (timestamp, level, service, route template, request and trace IDs, tenant, outcome and duration), ideally one canonical line per request plus events for retries and failures. Logging is asynchronous into a bounded buffer that drops and counts rather than blocking requests. An agent ships events to a pipeline that validates, redacts, samples successes while keeping every error, and routes data to a hot searchable tier for a few days and object storage after that. Trace IDs link logs to traces and metric exemplars, sensitive fields are blocked at the source with an allow-list, and each service has an ingest budget.

### Likely follow-up questions

- **Q:** How do you find all logs for one checkout across five services? **A:** Search by the shared `trace_id` or `request_id`, which every service attaches automatically from the propagated context.
- **Q:** Why not just log everything at debug level? **A:** Volume grows with traffic times lines per request, and the cost, search speed and backpressure all get worse. Sample successes and turn debug on temporarily for specific tenants or routes.
- **Q:** How do you stop a developer from logging a password? **A:** Use an allow-list of fields in the shared logging library, automated redaction in the pipeline, and tests or scanners that flag sensitive patterns.
- **Q:** What should happen if the log pipeline is down? **A:** Agents buffer to local disk up to a limit, applications keep serving, and dropped-event counters show how much was lost.
