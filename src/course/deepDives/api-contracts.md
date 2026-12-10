## The problem in plain words

Think of an API as a printed menu in a restaurant. Once customers have it in their hands, you can add a dish without trouble, but if you quietly change what "table 12" means or reuse an order number, the kitchen sends the wrong food. The menu is a promise that outlives the cooks who wrote it.

The catalog now has two very different clients. A mobile app lists products for shoppers, and some of those app versions will stay installed for years. A partner integration pages through all two million products every night to sync prices into its own system. Both depend on the same `GET /products` endpoint, and both retry requests when the network drops.

Without a careful contract, three things go wrong. A retried `POST /orders` creates a second order. A partner paging with `?page=41` sees a product twice or misses one because the list moved under it. A field renamed from `price` to `amount` crashes every app that was never updated. None of these are server bugs in the usual sense: the code does exactly what it was written to do. The contract was the mistake. The trace explorer below shows the offset problem step by step, and the Python exercise at the end has you build a keyset page.

## Key terms

- **Resource** — A thing the API exposes, such as a product or an order, identified by a stable URL like `/products/42`.
- **Safe method** — A method that should not change server state. `GET` and `HEAD` are safe, so caches and crawlers may call them freely.
- **Idempotent method** — A method where sending the same request twice has the same effect as sending it once. `PUT` and `DELETE` are idempotent; `POST` is not by default.
- **Idempotency key** — A unique value the client sends with a non-idempotent request so the server can recognise a retry and return the original result.
- **Offset pagination** — Asking for a page by position, for example "skip 2,000 rows, return 50".
- **Keyset (cursor) pagination** — Asking for rows strictly after the last row you saw, using the sort key and a tie-breaking ID.
- **Backward-compatible change** — A change that existing clients can ignore safely, such as adding an optional field.

## How it works, step by step

### 1. Let methods carry meaning

HTTP already defines what methods promise, and clients, proxies and caches rely on those promises. Use `GET /products/42` to read, `PUT /products/42` to replace, `PATCH` for partial updates, `DELETE` to remove and `POST /orders` to create something whose ID the server assigns.

The reason this matters is retries. A mobile client on a train cannot tell whether a request that timed out reached the server. For `GET`, `PUT` and `DELETE` it can simply send the request again. For `POST`, a blind retry may create a second order and charge the shopper twice.

### 2. Make creates retry-safe with idempotency keys

The fix is an **idempotency key**:

1. The client generates a random key, such as a UUID, once per logical action and sends it as `Idempotency-Key: 7f3c...`.
2. The server looks up the key in a table scoped to that client. If it is new, the server records it as "in progress", performs the work and stores the response alongside the key.
3. If the same key arrives again, the server returns the stored response instead of doing the work again.
4. If the same key arrives with a *different* request body, the server rejects it, because the client has a bug.

Keys expire after a window such as 24 hours. The lookup and the business write should commit in the same database transaction; otherwise a crash between them recreates the original problem.

### 3. Page with cursors, not positions

Offset pagination translates to SQL like this:

```
SELECT * FROM products ORDER BY created_at DESC, id DESC
LIMIT 50 OFFSET 2000;
```

The database must find and throw away 2,000 rows before returning 50, so page 400 costs about 400 times as much as page 1. Worse, positions move. If a product is published while a shopper reads newest-first, every row slides down one place and the last item of the previous page shows up again. A deletion slides rows up and one item is never shown.

Keyset pagination asks for rows after a known row instead:

```
SELECT * FROM products
WHERE (updated_at, id) > ($1, $2)
ORDER BY updated_at, id
LIMIT 50;
```

With an index on `(updated_at, id)`, the database jumps straight to the starting point and reads 50 entries, however deep the client is. The server returns the last `(updated_at, id)` as an opaque, base64-encoded **cursor** so clients do not build their own. The `id` breaks ties between products that share a timestamp; without it, two rows with the same `updated_at` could straddle a page boundary and one would be lost.

For a partner sync this ordering has a pleasant property: if a product's price changes mid-sync, its `updated_at` jumps past the cursor and the product is delivered again near the end. That is exactly what a sync needs.

### 4. Evolve without breaking

Within one version, only make **additive** changes: new optional fields, new endpoints, new enum values that clients are told to tolerate. Clients must ignore fields they do not recognise. Removing a field, renaming it, changing its type or tightening validation is a breaking change. It needs either a new version (`/v2/products`) or a deprecation period: announce it, send a `Deprecation` or `Sunset` header, track who still calls the old shape and switch it off only when traffic reaches zero.

### 5. Return errors one way

Pick one error shape and use it everywhere, for example `{ "code": "OUT_OF_STOCK", "message": "...", "request_id": "..." }` with a matching HTTP status. Clients branch on the stable `code`, never on the human message. RFC 9457 (Problem Details) is a common standard shape for this.

## Worked example

The partner syncs 2,000,000 products at 50 per page, which is 40,000 requests.

| Method | Rows read for page *p* | Rows read for the whole sync |
|---|---|---|
| Offset | 50 × *p* | 50 × (1 + 2 + … + 40,000) ≈ 40 billion |
| Keyset | 50 | 50 × 40,000 = 2 million |

The offset total is 50 × 40,000 × 40,001 / 2 = 40,000,200,000 row reads. Even at a fast 5 million rows per second of index scanning, that is over two hours of pure discard work, against under a second for keyset. The simulation further down lets you find the deepest offset page that stays under 5,000 rows read: page 100.

Now the retry. A shopper taps "Place order" and the request times out after 10 seconds. Without a key, the app's automatic retry creates order 9001 *and* order 9002. With `Idempotency-Key: k1`, the second request finds `k1` stored with the response for order 9001 and returns it unchanged. One order, one charge.

## How real systems do it

- **Stripe API**: Accepts an `Idempotency-Key` header on `POST` requests, stores the first response, and returns an error if the same key is reused with different parameters. Its list endpoints page with `starting_after` and `ending_before` object IDs rather than offsets.
- **GitHub REST API**: Returns pagination URLs in a `Link` header, and many endpoints use cursor parameters, so clients follow `rel="next"` instead of computing page numbers.
- **PostgreSQL**: Row-value comparison `(a, b) > (x, y)` works with a composite B-tree index on `(a, b)`, which is what makes keyset queries a single index range scan.
- **Google Cloud APIs**: Use opaque `pageToken` and `nextPageToken` fields and publish compatibility rules that classify which schema changes are breaking.
- **Protocol Buffers and OpenAPI**: Tools such as `buf breaking` and OpenAPI diff checkers fail a CI build when a change removes or renames a field.

## Edge cases and misconceptions

- **Misconception:** `PUT` is always safe to retry, so it needs no care. **Reality:** It is idempotent only if the body is a full replacement. `PUT /cart/items` with "add one more" semantics is not idempotent, whatever the method says.
- **Edge case:** The first request is still running when its retry arrives. Store the key as "in progress" and return `409 Conflict` or wait, rather than starting the work twice.
- **Misconception:** Cursor pagination cannot jump to page 500. **Reality:** That is true, and it is usually fine. Offer filters and search instead of page numbers, and keep offset only for shallow, human-facing lists.
- **Edge case:** A client requests `limit=100000`. Cap page size on the server and document the cap; otherwise one request can tie up a database connection for seconds.
- **Misconception:** Adding a new enum value is always backward compatible. **Reality:** A client with an exhaustive `switch` statement may crash on an unknown value. Tell clients from day one to handle unknown values.

## Explaining it in an interview

I would model the catalog as resources with standard method semantics so retries are predictable: `GET`, `PUT` and `DELETE` are safe to repeat, and `POST /orders` requires an `Idempotency-Key` that the server stores with the result in the same transaction as the order. Lists page with opaque cursors over an index on `(sort key, id)`, which keeps every page at constant cost and avoids duplicates or gaps when rows are inserted. Within a version I only add optional fields, clients ignore unknown fields, and breaking changes go through a new version or a deprecation window that I track by client version. Errors use one shape with a stable machine-readable code.

### Likely follow-up questions

- **Q:** How long should idempotency keys be kept? **A:** Longer than any realistic retry window, typically 24 hours, and scoped per client so two clients cannot collide.
- **Q:** How do you show a total count with cursor pagination? **A:** Return an estimate or compute the count separately and cache it; an exact `COUNT(*)` over millions of rows on every page is expensive.
- **Q:** URL versioning or header versioning? **A:** URL versions are visible, easy to route and cache-friendly; header versions keep URLs stable. The important part is having one documented policy.
- **Q:** What happens to the cursor if the row it points to is deleted? **A:** Nothing breaks, because the cursor stores values, not a row reference. The next query still asks for rows greater than those values.
