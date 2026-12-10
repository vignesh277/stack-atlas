## The problem in plain words

A kitchen has a fridge, a spice rack, a knife block and a pantry. Each is organised for how you reach for things: spices by name at eye level, knives by size, leftovers by date. Nobody stores soup in the knife block. Databases work the same way. Each storage model lays data out for a particular kind of question, and is fast for that question and slow or awkward for others.

The catalog has outgrown "one table per thing". Products now have variants (sizes, colours) and dozens of optional attributes. Every shopper has an activity timeline: views, wish-list adds and purchases, written constantly and read newest first. Merchandising wants "customers who bought this also bought" links several hops deep. And shoppers expect a search box that understands "trail running shoe waterproof" and ranks results sensibly.

Teams often pick a database because it is popular, then discover months later that their main query needs joins it doesn't support, or a partition that grows forever. The better approach is to list the **access patterns** first (who reads what, how often, by which key, in which order) and pick the store that serves them. The trace explorer below shows how a derived store such as search stays consistent with the source of truth, and the Python exercise has you design a bounded partition key.

## Key terms

- **Access pattern** — A specific query the application runs, with its key, filter, sort order and frequency, such as "latest 50 events for user U".
- **Source of truth** — The one store whose copy of a fact wins in a disagreement. Every other copy is derived.
- **Normalisation** — Storing each fact once and linking with keys, so updates touch one place.
- **Aggregate** — A cluster of data that is read and written together, such as a product with its variants.
- **Partition key** — In distributed stores, the value that decides which node holds a row. All rows with the same key live together.
- **Clustering key** — The sort order of rows inside one partition.
- **Inverted index** — A map from each word to the documents containing it, which is how search engines find matches quickly.

## How it works, step by step

### 1. Relational: facts with rules

Relational databases such as PostgreSQL store normalised rows in tables and let you join them in any combination. Their strengths are **constraints** (a price must be positive, an order must reference a real product) and **transactions** (debit stock and create the order together or not at all). Prices, inventory, orders and payments belong here, because these facts must be correct and are queried in many different ways.

The cost is that very large, write-heavy, single-pattern workloads are harder to spread across many machines, and a deeply nested object needs several joins to reassemble.

### 2. Document: the aggregate as one record

Document stores such as MongoDB or DynamoDB (used as a document store) keep an aggregate as one JSON-like record:

```
{ "id": 42, "name": "Trail shoe",
  "variants": [ { "size": 9, "colour": "blue", "sku": "42-9-B" } ],
  "attributes": { "waterproof": true, "drop_mm": 6 } }
```

A product page needs exactly this shape, so one read returns everything without joins, and new attributes need no schema migration. The weakness is relationships *between* documents: "all orders containing a blue size-9 variant" either needs a secondary index or copies of data in several documents that must be kept in step.

### 3. Wide-column: one table per query

Wide-column stores such as Cassandra and ScyllaDB group rows by **partition key** and sort them by **clustering key**. You design a table for each query:

```
CREATE TABLE timeline (
  user_id text, bucket int, at timestamp, event text,
  PRIMARY KEY ((user_id, bucket), at)
) WITH CLUSTERING ORDER BY (at DESC);
```

"Latest 50 events for this user" becomes a single read from one partition, already sorted. Writes are appended cheaply, which suits timelines, sensor data and logs. The trade-off is that you cannot ask a question the table wasn't designed for without building another table.

### 4. Graph: relationships as first-class data

Graph databases such as Neo4j store nodes and edges and make multi-hop traversals cheap: "products bought by people who bought this product, excluding ones already in the cart". In SQL this becomes a chain of self-joins whose cost grows quickly with each hop. Many recommendation systems, however, precompute these links offline and serve them from a key-value store, so check whether you need live traversals before adding a graph database.

### 5. Search: relevance, not exactness

Search engines such as Elasticsearch and OpenSearch build an **inverted index**: each term points to the products that contain it, with statistics used to rank results (BM25 is a common scoring function). They handle typos, synonyms, stemming and facets ("waterproof: yes, size: 9"). They are almost never the source of truth. They are a derived copy, rebuilt from the primary database whenever needed.

### 6. Keeping derived stores honest

Once you have more than one store, the hard part is keeping them consistent. Writing to PostgreSQL and then to search from application code (a **dual write**) fails whenever the process crashes between the two writes, and races when two updates interleave. The safer pattern is:

1. Commit the change to the source of truth.
2. Capture it from the database's commit log with change data capture (CDC), for example Debezium reading PostgreSQL's write-ahead log.
3. Apply changes to derived stores in commit order, idempotently, and monitor the lag.

## Worked example

A heavy shopper generates 200 timeline events a day at about 500 bytes each.

- Per day: `200 × 500 B = 100 KB`.
- Per month: `100 KB × 30 = 3 MB`.
- Per year with `user_id` alone as the partition key: `36 MB`, and it keeps growing forever.

Large partitions hurt in wide-column stores: they are slow to compact, slow to repair and all their reads land on the same replicas. A common guideline is to keep partitions well under 100 MB. Adding a time **bucket** to the partition key bounds the size:

| Bucket size | Partition size for this user | Partitions per year |
|---|---|---|
| 1 month | 3 MB | 12 |
| 12 months | 36 MB | 1 |
| 24 months | 72 MB | 0.5 |
| 36 months | 108 MB | 0.33 |

With 12-month buckets, "latest 50 events" reads one partition except in early January, when it may also read the end of last year's bucket. The simulation further down lets you find the largest bucket that keeps a partition at or below 100 MB (33 months).

Now the store choices for the whole catalog:

| Feature | Store | Source of truth? |
|---|---|---|
| Prices, stock, orders | PostgreSQL | Yes |
| Product page payload | PostgreSQL JSONB or a document cache | Derived |
| Shopper timeline | Cassandra, bucketed by year | Yes, for events |
| Search box | OpenSearch, fed by CDC | Derived |
| "Also bought" | Precomputed nightly into a key-value store | Derived |

## How real systems do it

- **PostgreSQL**: `JSONB` columns with GIN indexes cover many document-style needs, built-in full-text search handles simple search, and PostGIS adds geospatial queries, so one database often goes a long way before a second store is justified.
- **Amazon DynamoDB**: Single-table designs choose partition and sort keys from the list of access patterns up front; global secondary indexes add new access paths at extra write cost.
- **Apache Cassandra**: Requires the full partition key for efficient reads, and warns operators about large partitions during compaction.
- **Elasticsearch and OpenSearch**: Index documents asynchronously and make them searchable after a refresh interval (one second by default), so search is eventually consistent with the source.
- **Debezium**: Streams row-level changes from PostgreSQL, MySQL and other databases' logs into Kafka, which is the usual way to feed search indexes and caches.

## Edge cases and misconceptions

- **Misconception:** NoSQL means no schema. **Reality:** The schema moves into your application code and your partition keys, and changing it later can mean rewriting all the data.
- **Edge case:** A celebrity user or a hugely popular product creates a hot partition that one node cannot serve. Add a bucket or a random suffix to the key and read from several partitions.
- **Misconception:** Search can be the source of truth for product data. **Reality:** Search engines are built for ranking, not for durable, constrained writes. Rebuild them from the database.
- **Edge case:** A derived store falls behind during a CDC outage. Show its lag on dashboards, and keep critical reads, such as checkout prices, on the source of truth.
- **Misconception:** Using several specialised databases is always faster. **Reality:** Each store adds a consistency gap, a backup plan and an on-call skill. Add one only for a measured need.

## Explaining it in an interview

I start by listing access patterns with their keys, sort orders and volumes, then pick a store for each and name one source of truth per fact. For the catalog, prices, inventory and orders stay in PostgreSQL for constraints and transactions. The shopper timeline goes to a wide-column store partitioned by user and year with events clustered newest first, so the main query is one partition read and partitions stay bounded. Search runs on an inverted-index engine fed from the database's commit log through CDC rather than dual writes, and recommendations are precomputed. I would add each extra store only when a measured access pattern needs it.

### Likely follow-up questions

- **Q:** How do you choose a partition key? **A:** It must appear in every query for that table, spread load evenly across nodes, and keep each partition bounded in size over time.
- **Q:** Why not write to the database and the search index in one transaction? **A:** They are separate systems with no shared transaction, so a crash between writes leaves them inconsistent. CDC applies committed changes reliably.
- **Q:** When would you choose a document store over PostgreSQL JSONB? **A:** When the data is naturally one aggregate per key and you need to scale writes beyond one primary, and you don't need joins or multi-row transactions.
- **Q:** How do you add a new query to a Cassandra design? **A:** Create a new table shaped for that query and populate it from the same writes or from a backfill job.
