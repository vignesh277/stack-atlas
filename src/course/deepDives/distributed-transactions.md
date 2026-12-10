## The problem in plain words

Booking a holiday means reserving a flight, a hotel and a rental car from three different companies. No single company can promise "all three or none". If the car is unavailable after the flight is paid for, someone has to cancel the flight and refund you. Either a travel agent coordinates the cancellations, or each company reacts to the others' messages.

The catalog's checkout is now in the same position. **Orders**, **Payments** and **Inventory** are separate services, each with its own database. A single SQL transaction used to reserve stock, charge the card and create the order together. Now those are three commits in three databases, and any of them can fail, time out or crash halfway.

The failures are concrete. A shopper is charged but no order exists. Stock is reserved for an order that never completes, so other shoppers see the item as sold out. An "order placed" event is published for an order that was rolled back, and the warehouse starts packing. This lesson compares three tools: **two-phase commit** for atomicity across databases, **sagas** for long-running business workflows, and the **transactional outbox** for publishing events reliably. The trace explorer below follows a saga that has to compensate, and the Python exercise has you plan the compensations.

## Key terms

- **Atomicity** — All parts of an operation take effect, or none do.
- **Two-phase commit (2PC)** — A protocol where a coordinator first asks every participant to prepare, then tells all of them to commit or abort.
- **In-doubt participant** — A participant that has voted yes in 2PC but has not yet heard the final decision. It must keep its locks until it does.
- **Saga** — A sequence of local transactions, each paired with a compensating action that semantically undoes it.
- **Compensation** — A new action that reverses a completed step's business effect, such as a refund. It does not erase history.
- **Orchestration and choreography** — A saga is either driven by a central orchestrator that tells each service what to do, or by services reacting to each other's events.
- **Transactional outbox** — A table in a service's own database where events are written in the same transaction as the state change, then published by a relay.

## How it works, step by step

### Two-phase commit

1. **Prepare.** The coordinator sends "prepare" to Orders, Payments and Inventory. Each participant does its work, writes it durably to its log, takes the locks it needs and replies "yes". Or it replies "no" if it cannot.
2. **Decide.** If every participant voted yes, the coordinator writes "commit" to its own durable log. If anyone voted no or timed out, it writes "abort".
3. **Complete.** The coordinator sends the decision. Participants apply it and release their locks.

The key rule is that a participant that voted yes has given up the right to decide alone. If the coordinator crashes after collecting votes but before sending the decision, participants are **in doubt**: they cannot commit (others might have aborted) or abort (the coordinator might have decided commit). They hold their locks until the coordinator recovers. That is why 2PC is called a *blocking* protocol.

2PC works well inside one system, such as a distributed SQL database, or across a few databases in one data centre that support the XA standard. Across independently deployed services, payment providers and network boundaries, it couples everyone's availability to the coordinator.

### Sagas

A saga replaces one big transaction with steps that each commit locally:

| Step | Action | Compensation |
|---|---|---|
| 1 | Inventory: reserve stock | Release the reservation |
| 2 | Payments: charge the card | Refund the charge |
| 3 | Orders: confirm the order | Cancel the order |

If step 2 fails, the saga runs the compensations for the steps that completed (here, release the reservation) in reverse order. Compensations must be **idempotent** and must eventually succeed; a refund that fails is retried, not abandoned.

Sagas give up **isolation**. Between steps, other requests can see intermediate states. The shop must make those states safe and visible: the order shows as `PENDING`, and the reserved stock is not available to others but is not yet sold either. These are sometimes called *semantic locks*.

An **orchestrator** keeps the saga's state in its own database and drives each step, which makes the flow easy to read and monitor. With **choreography**, Inventory emits `StockReserved`, Payments reacts with `PaymentCaptured`, and so on. That removes the central component but spreads the flow across services, which gets harder to follow as steps are added.

### The transactional outbox

Every saga step needs to update its database *and* tell the next participant. Doing these as two separate actions, commit then publish, is a **dual write**: a crash between them loses the message, and publishing first risks announcing something that then rolls back.

The outbox fixes this:

1. In one local transaction, update the order row *and* insert an `OrderPlaced` row into an `outbox` table.
2. A relay process reads new outbox rows, either by polling or through change data capture on the database log, and publishes them to the message broker.
3. The relay marks rows as sent. If it crashes before marking a row, it publishes that row again after restarting.
4. Consumers record processed event IDs and ignore duplicates.

The result is **at-least-once** delivery of events whose state change definitely committed, which, combined with idempotent consumers, behaves like exactly-once processing.

## Worked example

Each of the three checkout steps succeeds 99% of the time on its first attempt, independently.

- Chance all three succeed first time: `0.99³ ≈ 0.970`, or 97.0%.
- At 10,000 checkouts per minute, about `10,000 × 0.030 = 300` checkouts a minute hit at least one failure and need a retry or compensation.

The simulation further down extends this model. With five services, `0.99⁵ ≈ 95.1%`, and with ten, `0.99¹⁰ ≈ 90.4%`. Retries and compensations are part of normal operation, not rare edge cases, which is why the saga's state must be stored and every step made idempotent.

Now a 2PC failure. Suppose each prepare takes locks on 1 inventory row, the coordinator crashes after collecting votes, and recovery takes 5 minutes. A hot product sells 20 units a minute. For those 5 minutes, every checkout touching that row waits on the in-doubt lock: about 100 shoppers blocked by one crash. A saga in the same situation leaves one reservation `PENDING`, and other shoppers keep buying the remaining stock.

| Approach | Atomic? | Isolation | Blocks on coordinator failure? | Good fit |
|---|---|---|---|---|
| 2PC | Yes | Yes, via locks | Yes | Few participants, one trust boundary |
| Saga | Eventually, via compensation | No, intermediate states visible | No | Business workflows across services |
| Outbox | Local only | Local | No | Publishing events reliably from any service |

## How real systems do it

- **PostgreSQL**: Supports `PREPARE TRANSACTION` and `COMMIT PREPARED` for 2PC. Prepared transactions survive restarts and hold their locks until resolved, so leftover ones must be monitored.
- **Distributed SQL databases** such as Google Spanner and CockroachDB: Use commit protocols internally, with Paxos or Raft replicating the coordinator state so a single machine failure does not leave transactions in doubt.
- **Temporal**: A workflow engine often used to orchestrate sagas. Workflow state is persisted, activities are retried automatically, and compensations are ordinary code.
- **Debezium**: Provides an outbox event router that reads outbox rows from the database log and publishes them to Kafka, avoiding a polling relay.
- **Stripe and other payment APIs**: Accept idempotency keys, which make the "charge" step of a saga safe to retry after a timeout.

## Edge cases and misconceptions

- **Misconception:** Sagas give you the same guarantees as a database transaction. **Reality:** They give eventual atomicity through compensation, with no isolation between steps.
- **Edge case:** A compensation can't fully undo the step. An email has been sent, or the parcel has shipped. Design forward recovery instead: send a correction, or arrange a return.
- **Edge case:** The charge times out and the saga doesn't know whether it succeeded. Retry with the same idempotency key, or query the payment provider, before deciding to compensate.
- **Misconception:** The outbox delivers each event exactly once. **Reality:** It delivers at least once. Exactly-once *effects* come from deduplication in consumers.
- **Misconception:** 2PC is broken and should never be used. **Reality:** It is correct, just blocking. Inside a replicated database it is routine; across loosely coupled services it is usually the wrong tool.

## Explaining it in an interview

Checkout spans three services with separate databases, so there is no single transaction. I would model it as an orchestrated saga: reserve stock, charge the card with an idempotency key, then confirm the order, with compensations of release, refund and cancel run in reverse on failure. The order is visible as `PENDING` throughout so intermediate states are safe. Each service updates its state and writes the outgoing event to an outbox table in the same local transaction, and a CDC relay publishes it at least once to consumers that deduplicate by event ID. I would reserve 2PC for cases inside one database system, because a coordinator crash leaves participants holding locks.

### Likely follow-up questions

- **Q:** Why reserve stock before charging the card? **A:** Releasing a reservation is cheap and invisible to the shopper; refunding a charge is slow and visible. Order steps so that the easiest compensations come first.
- **Q:** How do you find sagas that are stuck? **A:** Store each saga's state and deadline, and alert on sagas that stay in a step past their deadline.
- **Q:** Orchestration or choreography? **A:** Orchestration for flows with more than a few steps or complex failure handling, since the logic lives in one place. Choreography for simple, loosely related reactions.
- **Q:** How does the outbox relay keep events in order? **A:** Publish rows in commit order per aggregate, usually by using the aggregate ID as the message key so one partition holds that aggregate's events.
