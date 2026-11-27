## The problem in plain words

Picture a restaurant with a master menu whiteboard in the kitchen and a chalkboard out front by the door. When the chef raises a price on the whiteboard, a runner walks out front to update the chalkboard. Until the runner arrives, diners at the door still read the old price even though the kitchen already switched.

Your online shop faces that same gap once it outgrows one database. A load balancer already spreads requests across `App server A` and `App server B`, both talking to a single PostgreSQL host. That one machine handles every shopper's `GET /products/42` lookup and every seller's price update. If traffic surges, it saturates; if its disk fails, the catalog goes dark.

**Database replication** keeps live copies of your catalog on additional machines. One **primary** accepts writes and streams changes to one or more **replicas**. Shoppers read product pages from a replica to offload the primary, and a replica can take over if the primary fails. The catch is that runner between machines: two healthy databases can briefly show different prices for product `42`.

## Key terms

- **Primary (leader)** — The node that accepts writes, assigns them a strict order, and records each commit in its log.
- **Replica (follower)** — A node that receives the primary's change stream, replays it locally, and typically serves read-only queries.
- **Write-ahead log (WAL)** — An append-only sequence of change records flushed to disk before data pages update, powering crash recovery and replication.
- **Replication lag** — The gap between the primary's latest commit and the last change a replica has applied, measured in time or log position.
- **Asynchronous and synchronous replication** — Async confirms a write after local commit on the primary; sync waits for at least one replica to receive or apply it first.
- **Read-your-writes** — A guarantee that a user who just updated a record immediately sees their own edit on follow-up reads.
- **Promotion and fencing** — Promotion turns a replica into the new primary after a failure; fencing isolates the old primary so it cannot accept conflicting writes.

## How it works, step by step

When a seller sends `PUT /products/42` to raise a price from `$10` to `$11`, the update moves through four stages rather than appearing everywhere at once.

### The four stages of a replicated write

1. **Local commit on the primary.** PostgreSQL validates the update, appends a record to its WAL at a monotonically increasing log position, flushes it to durable storage, and updates its pages.
2. **Acknowledgement to the caller.** Depending on replication mode, the primary either replies `200 OK` immediately or waits for a replica to confirm receipt.
3. **Ordered log shipping.** The primary streams WAL records to each replica in exact commit order. Later writes cannot overtake earlier ones, or replaying `$12` before `$11` would leave the replica stuck on the wrong price.
4. **Replay on the replica.** The replica saves the records and applies them to its local pages. Only after replay finishes does `GET /products/42` on that replica return `$11`.

> Acknowledgement, log transfer, and replay are three separate events; replication lag exists whenever the first finishes before the third.

### Asynchronous, synchronous, and semi-synchronous modes

Waiting for every replica sounds safe, yet it ties write latency and availability to the slowest node on the network.

In **asynchronous replication**, the primary replies right after step 1. Writes stay fast even when a replica slows down or reboots, at the cost of stale reads on lagging replicas and possible data loss if the primary dies before unshipped records leave the machine.

In **fully synchronous replication**, the primary waits for every replica before confirming the write. That prevents stale reads and single-node loss, but one offline replica stalls price updates across the whole shop.

Most production setups needing stronger durability use **semi-synchronous replication**: the primary waits for *one* designated replica (or a quorum) to persist the log record, while extra replicas catch up asynchronously.

### Routing reads and preserving read-your-writes

In the explorer below, `App server A` and `App server B` route writes to PostgreSQL and reads to the healthy read replica. Public shoppers rarely mind a two-second lag when browsing.

For the *seller* who just hit Save, seeing `$10` on refresh looks broken. You can provide **read-your-writes** without sending every shopper to the primary:

- **Pin writer reads to the primary.** Route the seller's reads (or reads for a few seconds after an edit) to the primary while public traffic stays on replicas.
- **Track the committed log position.** Return the committed position—say, `22`—with the write response and store it in the seller's session. On the next read, route to a replica when `applied >= 22`; otherwise fall back to the primary, or wait if it is down. You will code this rule in the Python exercise at the end.
- **Read critical data from the primary.** Checkout price checks and stock updates typically read the primary so a lagging replica never charges an old price.

### Failover, promotion, and split-brain

In the simulation further down, failing the primary halts new writes while sent WAL entries may still be in transit. Clicking **Promote replica** before they arrive makes the replica the new primary with its locally applied price and discards undelivered records, silently reverting a confirmed `$12` back to `$10`.

Even riskier is **split-brain**: if the old primary only lost network access rather than power, promoting a replica without isolating it lets lingering app connections keep writing to the old primary while new traffic writes to the new one. Production failovers require **fencing**—revoking the old primary's network, power, or storage access before the new primary accepts writes.

## Worked example

Trace the lag timeline from the simulation further down, then check latency and catch-up math.

### Tracing lag and promotion loss

Product `42` starts at `$10` on both nodes at `t = 0` with an async lag of `3` ticks. Because the log is ordered, each write arrives at `max(time + lag, previous_due)`:

| Tick | Action | Primary | In-transit WAL | Replica | Outcome |
|---|---|---|---|---|---|
| `t = 0` | Start | `$10` | Empty | `$10` | Fresh |
| `t = 0` | Write `+$1` | `$11` | `$11` (`t = 3`) | `$10` | Stale by 1 |
| `t = 1` | Write `+$1` | `$12` | `$11` (`t = 3`), `$12` (`t = 4`) | `$10` | Stale by 2 |
| `t = 2` | Fail primary | Offline | `$11` (`t = 3`), `$12` (`t = 4`) | `$10` | Writes blocked |
| `t = 2` | Promote | Fenced | Discarded | `$10` | 2 writes lost |

### Write latency and catch-up arithmetic

Suppose the primary commits in `12 ms`, same-region round trip to a replica is `2 ms`, and the replica flushes WAL in `3 ms`:

```
Async write = 12 ms
Sync write  = 12 + 2 + 3 = 17 ms
```

Inside one region, `5 ms` is modest; across continents (`90 ms` round trip), sync writes exceed `105 ms`.

Now suppose bulk edits leave a replica `30` ordered entries behind, and after writes stop, the replica replays `10` entries/s:

```
Catch-up time = 30 / 10 = 3 s
```

At `45` entries, catch-up takes `4.5 s`. If incoming writes sustain `12` entries/s while replay caps at `10` entries/s, lag grows by `2` entries every second until writes throttle.

## How real systems do it

- **PostgreSQL** streams physical WAL indexed by a 64-bit Log Sequence Number (`LSN`). Per-transaction `synchronous_commit` chooses among `local` (async), `remote_write`, `on` (replica flushed WAL), and `remote_apply` (replayed for readers). **Replication slots** retain WAL for replicas, and `pg_stat_replication` reports lag.
- **MySQL** replicates via its binary log (`binlog`), typically with `binlog_format = ROW` and Global Transaction Identifiers (`GTID`) for clean failover tracking. Replication is async by default; the semi-sync plugin waits until one replica writes the event to its relay log.
- **Amazon Aurora** decouples compute from shared distributed storage. The primary writes redo logs across availability zones, and up to 15 read replicas share that storage volume, applying only lightweight page-cache invalidations so lag typically stays in tens of milliseconds.
- **Redis** uses async leader-follower replication with an in-memory backlog for partial resync (`PSYNC`). `WAIT numreplicas timeout` pauses until replicas acknowledge a write offset, though persistence and failover policy still govern durability.

## Edge cases and misconceptions

- **Misconception:** A healthy replica always serves the latest committed data. **Reality:** Health probes verify the process responds, not that replay is caught up; an async replica can pass every check while lagging seconds or minutes behind.
- **Misconception:** Replicas replace backups. **Reality:** An accidental `DELETE` or `DROP TABLE` replays onto every replica almost immediately; you still need independent point-in-time backups.
- **Edge case:** Non-monotonic reads across replicas. Routing a shopper to Replica 1 (`50 ms` lag) and then Replica 2 (`3 s` lag) makes a price appear to jump backward from `$11` to `$10`; sticky replica routing or LSN checks prevent this.
- **Edge case:** Stale snapshots after lag drains. Even after a `30`-entry backlog drains in `3 s`, a long-running report opened earlier under snapshot isolation (MVCC) keeps reading its old snapshot—and on PostgreSQL can conflict with replay unless `hot_standby_feedback` is tuned.
- **Edge case:** Primary disk full from retained WAL. A dead replica holding an open replication slot stops the primary from pruning WAL segments until disk fills and writes halt; cap retention with `max_slot_wal_keep_size`.

## Explaining it in an interview

Frame replication around its two goals—read scaling and primary failover—and state your consistency contract explicitly. For our catalog, I would run one PostgreSQL primary streaming WAL to read replicas. Public `GET /products/42` traffic reads from replicas, while writes, checkout prices, and a seller's immediate post-edit reads go to the primary—or to a replica only once its applied LSN reaches the write's committed LSN. I would keep read-scaling replicas asynchronous for low write latency, add a semi-synchronous standby in another availability zone if losing committed writes on failover is unacceptable, and pair fenced promotion with independent backups.

### Likely follow-up questions

- **Q:** How do you guarantee read-your-writes without sending all reads to the primary? **A:** Return the committed LSN with the write, store it in the session, and read a replica only when `applied >= required` (falling back to the primary otherwise), or pin the writer to the primary for a short window.
- **Q:** What if the old primary recovers after failover? **A:** Without fencing, lingering connections can write to it and cause split-brain; fence it at the network, power, or storage layer before promotion, then rewind (`pg_rewind`) or rebuild it as a follower.
- **Q:** Why can lag spike even with sub-millisecond network latency? **A:** Lag includes replay time: bulk updates, missing indexes on row-based replicas, heavy analytical queries competing for I/O or locks, or single-threaded apply limits can starve replay.
- **Q:** When is synchronous replication worth the write latency? **A:** Use semi-sync or sync replication when silently losing an acknowledged write is unacceptable—such as payments, orders, or balances—and keep the standby in the same region so the added round trip stays a few milliseconds.
