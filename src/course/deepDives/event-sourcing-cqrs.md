## The problem in plain words

A bank statement doesn't just show your balance; it lists every deposit and withdrawal that produced it. If the balance looks wrong, you can trace exactly how it got there. If you want a new view, such as spending by month, you can compute it from the same list. The balance is a summary. The transactions are the facts.

The catalog's inventory table worked the other way. It held one row per product with a `stock` column, and every reservation overwrote it. When the warehouse disputed a stock-out ("we had 40 units yesterday, where did they go?"), there was no answer. The row said 0, and the history was gone.

**Event sourcing** stores the facts instead: `StockAdded 40`, `StockReserved 2`, `ReservationReleased 2`, each appended to a log and never changed. The current stock is computed by replaying them. **CQRS** (Command Query Responsibility Segregation) goes with it naturally: commands append events to the log, and separate read models, built from those events, answer queries. The trace explorer below shows two writers racing to reserve the same stock, and the Python exercise has you replay a stream into a current count.

## Key terms

- **Event** — An immutable record of something that happened, named in the past tense, such as `StockReserved { sku: 42, qty: 2 }`.
- **Event stream** — The ordered list of events for one aggregate, such as all events for SKU 42.
- **Aggregate** — The unit of consistency whose events form one stream; every rule about it can be checked by reading only its own events.
- **Fold (replay)** — Applying events one by one to an empty state to compute the current state.
- **Expected version** — The stream version a writer believes is current. The append fails if another writer has added events since.
- **Snapshot** — A saved copy of an aggregate's state at some version, so loads don't replay from the very first event.
- **Projection (read model)** — A query-optimised view built by consuming events, such as "available stock by store".

## How it works, step by step

### 1. Commands become events

A command is a request that may be refused: "reserve 2 units of SKU 42". To handle it:

1. Load the aggregate by reading its stream (and its latest snapshot, if any) and folding the events into the current state.
2. Check the business rules against that state. Is enough stock available?
3. If they pass, produce one or more events: `StockReserved { qty: 2 }`.
4. Append them to the stream, stating the version you loaded.

Events describe outcomes, not requests. `StockReserved` means it happened; there is no event for a reservation that was refused, unless the business wants to record refusals as facts too.

### 2. Concurrency with expected versions

Two shoppers try to reserve the last unit at the same moment. Both load the stream at version 7, both see 1 unit available, both produce `StockReserved 1`. The first append says "expected version 7", matches and succeeds, so the stream is now at version 8. The second append also says "expected version 7", which no longer matches, and the store rejects it.

The second handler reloads (now at version 8, 0 units available), re-checks the rule, and refuses the reservation. This is **optimistic concurrency**: no locks are held while the handler thinks, and conflicts are detected at append time.

### 3. Folding and snapshots

Loading an aggregate means replaying its events:

```
state = {stock: 0}
for event in stream:
    if event.type == "StockAdded":          state.stock += event.qty
    if event.type == "StockReserved":       state.stock -= event.qty
    if event.type == "ReservationReleased": state.stock += event.qty
```

A busy product may have hundreds of thousands of events. Replaying them all on every command is slow, so the system periodically writes a **snapshot** (state plus the version it covers). Loading becomes: read the latest snapshot, then fold only the events after it.

### 4. CQRS: separate read models

The product page needs "available units at stores near me"; the warehouse dashboard needs "reservations expiring in the next hour". Neither query is easy against a raw event log. So **projectors** subscribe to the event log and maintain read models shaped for each query, often in an ordinary database table or a cache.

Each projector stores the position of the last event it applied, in the same transaction as its update. After a crash, it resumes from that position, and because it skips events at or below it, replays don't double-count.

Projections are disposable. To fix a bug in one, or add a new one, delete it and replay the log from the beginning.

### 5. Evolving events

Events are stored forever, but their shape changes. When `StockReserved` gains a `store_id` field, old events don't have it. Common approaches are **upcasters**, small functions that convert old event versions to the current shape as they are read, and new event types for genuinely different facts. Never edit stored events in place.

## Worked example

**Snapshot interval.** Loading costs about 2 ms to read the snapshot plus 0.05 ms per event fetched and applied after it.

| Events since snapshot | Load time |
|---|---|
| 0 | 2 ms |
| 100 | 7 ms |
| 360 | 20 ms |
| 1,000 | 52 ms |
| 5,000 | 252 ms |

The formula is `2 + 0.05 × events`. To keep loads at or below 20 ms, snapshot at least every 360 events. The simulation further down uses this model.

**Concurrency.** SKU 42 is at version 7 with 1 unit left:

1. Handler A loads v7, sees stock 1, appends `StockReserved 1` with expected version 7. Success, stream at v8.
2. Handler B loads v7, sees stock 1, appends with expected version 7. Rejected: the stream is at v8.
3. Handler B reloads v8, sees stock 0, and returns "out of stock".

No unit is sold twice, and no lock was held.

**Projection lag.** The projector applies 5,000 events per second. A flash sale produces 8,000 events per second for 60 seconds. The projector falls `3,000 × 60 = 180,000` events behind, and catching up at the end takes `180,000 / 5,000 = 36` seconds even after traffic stops. At the end of the sale the projector is applying events that happened 22.5 seconds earlier (it has processed `5,000 × 60 = 300,000` events, which the sale produced by second `300,000 / 8,000 = 37.5`), so the product page shows stock up to about 22 seconds stale. That is acceptable for browsing, but checkout must re-check stock through a command, never through the projection.

## How real systems do it

- **EventStoreDB**: A database built for event streams, with appends that take an expected version and subscriptions that let projectors follow the log.
- **Axon Framework**: A Java framework for event sourcing and CQRS, with aggregates, snapshots and upcasters built in.
- **Apache Kafka**: Often used to distribute events to projectors and other services. It is less suited to being the per-aggregate store itself, because it has no built-in "append only if this stream is at version N" check.
- **PostgreSQL**: Many teams implement an event store as a table with a unique constraint on `(stream_id, version)`, which makes the expected-version check a single insert that fails on conflict.
- **Marten**: A .NET library that turns PostgreSQL into an event store with projections.

## Edge cases and misconceptions

- **Misconception:** Event sourcing and CQRS must be used together. **Reality:** CQRS can use ordinary tables for writes and reads. Event sourcing without separate read models works for simple aggregates. They combine well but are separate ideas.
- **Edge case:** A projector replays history and triggers side effects again, such as resending emails. Keep side effects in separate handlers that track what they've already done, and never run them during rebuilds.
- **Edge case:** A shopper reserves an item and immediately sees it still available, because the projection lags. Return the new stream version from the command and let the client wait until the projection reaches it, or read that aggregate directly.
- **Misconception:** Events can't be deleted, so personal data is stuck forever. **Reality:** Common approaches keep personal data out of events, or encrypt it with a per-person key that is destroyed on request ("crypto-shredding").
- **Misconception:** Every service benefits from event sourcing. **Reality:** It adds real complexity. Use it where history is valuable in itself: inventory, ledgers, audits, workflows.

## Explaining it in an interview

For inventory, where every stock movement must be explainable, I would store events per SKU rather than overwriting a stock column. Commands load the stream, from a snapshot plus later events, check the rules and append with an expected version, so concurrent reservations conflict instead of overselling. Projectors subscribe to the log and build read models for the product page and the warehouse dashboard, storing their position transactionally so they are idempotent and can be rebuilt by replaying. Projections are eventually consistent, so checkout always goes through a command, and old event shapes are handled with upcasters.

### Likely follow-up questions

- **Q:** How do you choose aggregate boundaries? **A:** Make each aggregate the smallest unit whose rules can be checked from its own events alone, such as one SKU's stock. Larger aggregates mean more conflicts.
- **Q:** How do you query across all products? **A:** Through a projection built for that query, never by replaying every stream at request time.
- **Q:** What if an event was recorded wrongly? **A:** Append a correcting event. The history then shows both the mistake and its correction, which is what auditors want.
- **Q:** How large can a stream get? **A:** As large as you let it. Snapshots bound load time, and some systems close a stream periodically and start a new one from a summary event.
