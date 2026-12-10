## The problem in plain words

A nightclub bouncer with a guest list can answer "is this person on the list?" exactly, but the list grows with every guest. Now imagine the bouncer has only a small notepad. A clever bouncer can still say "definitely not on the list" for most strangers, at the cost of occasionally waving through someone who only *looks* like a guest. That trade, a tiny notepad in exchange for a small, known error, is the idea behind probabilistic sketches.

The catalog has three questions like this. The storage engine wants to know whether a product key might be in a file on disk before paying for a disk read. Analytics wants the number of *distinct* visitors per day, and there are tens of millions of them. The home page wants the top 20 trending products in the last hour from 50,000 product views per second. Exact answers need memory proportional to the data: every key, every visitor ID, a counter per product. Sketches answer in a fixed, small amount of memory, with an error you choose in advance.

The trace explorer below follows a lookup through a Bloom filter, the simulation lets you trade memory for false positives, and the Python exercise has you read an estimate from a count-min sketch.

## Key terms

- **Sketch** — A compact data structure that summarises a large stream and answers one kind of question approximately.
- **Bloom filter** — A bit array that answers "is this key in the set?" with either "definitely not" or "maybe".
- **False positive** — A "maybe" answer for a key that is not actually in the set. Bloom filters never give false negatives.
- **HyperLogLog (HLL)** — A sketch that estimates how many *distinct* items appeared, using a few kilobytes.
- **Count-min sketch** — A grid of counters that estimates how often each item appeared. It can overcount but never undercounts.
- **Mergeable** — Two sketches built on different machines can be combined into one sketch of the combined data.
- **Hash function** — A function that maps an item to a pseudo-random number. Sketches use hashes to spread items evenly.

## How it works, step by step

### Bloom filters: membership

A Bloom filter is an array of *m* bits, all starting at 0, plus *k* hash functions.

1. **Insert** a key: compute its *k* hashes, take each modulo *m*, and set those *k* bits to 1.
2. **Query** a key: compute the same *k* positions. If any bit is 0, the key was never inserted, because insertion would have set it. If all are 1, the key is *probably* present.
3. A false positive happens when other keys have, between them, set all *k* bits of a key that was never inserted.

With *n* keys, the false-positive rate is approximately `(1 − e^(−kn/m))^k`. The best number of hashes is `k = (m/n) × ln 2`, and at that setting the rate simplifies to about `0.6185^(m/n)`. So the only real knob is **bits per key**: about 10 bits per key gives roughly 1%, and each extra 4.8 bits per key divides the rate by ten.

Storage engines such as LSM trees keep one Bloom filter per on-disk file. A point lookup checks each file's filter in memory and skips files that answer "definitely not", which removes most wasted disk reads for keys that don't exist.

### HyperLogLog: counting distinct items

HLL rests on a simple observation: if you hash items to random bit strings, seeing a hash that starts with many zeros suggests you have seen many distinct items. A run of 10 leading zeros happens about once per 1,024 random hashes.

1. Hash each visitor ID to 64 bits.
2. Use the first *p* bits to pick one of `m = 2^p` registers.
3. In the remaining bits, find the position of the first 1 bit (the leading-zero run plus one).
4. Store the maximum such value seen in that register.
5. Estimate the distinct count from a corrected harmonic mean of `2^register` across all registers.

Repeated visitors hash to the same value, so they never change the result: HLL counts *distinct* items by design. The relative standard error is about `1.04 / √m`. With `m = 16,384` registers (6 bits each, about 12 KB), the error is about 0.8%. Two HLLs merge by taking the maximum of each register, so you can build one per server per hour and combine them into a daily total.

### Count-min sketch: frequencies

A count-min sketch is a grid of *d* rows and *w* columns of counters, with one hash function per row.

1. To **add** an item, hash it once per row and increment the counter at that column in each row.
2. To **estimate** an item's count, look up its counter in every row and take the **minimum**.

Other items that collide with yours add to your counters, so every counter is at least the true count. Taking the minimum picks the row with the fewest collisions. With width `w = ⌈e/ε⌉` and depth `d = ⌈ln(1/δ)⌉`, the overcount is at most `ε × N` (where *N* is the total number of events) with probability at least `1 − δ`. To find trending products, pair the sketch with a small heap of the current top *K* candidates and update the heap whenever an item's estimate exceeds the smallest entry.

## Worked example

**Bloom filter sizing.** The catalog's storage holds 100 million product keys. You want 1% false positives.

- Bits per key: `0.6185^b = 0.01` gives `b = ln(0.01) / ln(0.6185) ≈ 9.6`, so use 10.
- Total memory: `100,000,000 × 10 bits = 1 billion bits ≈ 125 MB`.
- Hash functions: `k = 10 × 0.693 ≈ 7`.

Storing the keys themselves at 16 bytes each would take 1.6 GB, so the filter is about 13 times smaller.

| Bits per key | False-positive rate | Memory for 100M keys |
|---|---|---|
| 5 | ≈ 9.1% | 62.5 MB |
| 10 | ≈ 0.82% | 125 MB |
| 15 | ≈ 0.075% | 187.5 MB |
| 20 | ≈ 0.0067% | 250 MB |

The simulation further down plots this curve; find the smallest bits per key that keeps the rate at or below 1%.

**Count-min sizing.** For trending products you want an overcount of at most 0.01% of the hour's traffic with 99% confidence. At 50,000 views per second, an hour is `N = 180 million` views. Then `ε = 0.0001`, so `w = ⌈2.718 / 0.0001⌉ = 27,183` columns, and `d = ⌈ln 100⌉ = 5` rows. That is about 136,000 counters, roughly 544 KB with 4-byte counters, and the overcount is at most 18,000 views per product. Since a genuinely trending product gets hundreds of thousands of views an hour, that error doesn't change the top 20.

## How real systems do it

- **RocksDB and Cassandra**: Keep a Bloom filter per SSTable. RocksDB exposes bits per key as a table option, and Cassandra exposes `bloom_filter_fp_chance` per table.
- **Redis**: The `PFADD`, `PFCOUNT` and `PFMERGE` commands implement HyperLogLog with a standard error of about 0.81% in at most 12 KB per key.
- **Google BigQuery and Amazon Redshift**: `APPROX_COUNT_DISTINCT` and similar functions use HyperLogLog-style algorithms to count distinct values far faster than exact counting.
- **Apache DataSketches**: An open-source library with production implementations of HLL, count-min, theta sketches and quantile sketches, used in systems such as Apache Druid.
- **Chrome Safe Browsing (historically)**: Used a local Bloom-filter-like structure so most URLs could be cleared without asking a server.

## Edge cases and misconceptions

- **Misconception:** A Bloom filter "maybe" means the key is there. **Reality:** It means you must check the real data. Only "no" is certain.
- **Edge case:** The filter receives ten times the keys it was sized for. The false-positive rate climbs steeply toward 100% and the filter stops saving reads. Rebuild filters from the expected key count, or use a scalable variant that adds new filters as it grows.
- **Edge case:** You need deletes. Clearing bits can remove other keys' bits and create false negatives. Use a counting Bloom filter or a cuckoo filter, both of which support deletion at extra memory cost.
- **Misconception:** HLL is inaccurate for small counts. **Reality:** Practical implementations switch to exact or linear counting at low cardinalities, so small counts are close to exact.
- **Misconception:** Sketches can replace exact counters everywhere. **Reality:** Never use them for money, stock levels or anything a customer can dispute. Use them where a small, bounded error doesn't change the decision.

## Explaining it in an interview

When exact answers would need memory proportional to the data, I reach for sketches with a known error bound. For "does this key exist?" in front of disk, a Bloom filter at about 10 bits per key gives roughly 1% false positives and no false negatives, so most misses skip the disk. For distinct visitors, HyperLogLog gives under 1% error in about 12 KB and merges across servers by taking register maxima. For trending products, a count-min sketch with a top-K heap estimates frequencies with one-sided error. I size each from the expected volume and the error I can tolerate, and I keep them away from anything that needs an exact answer.

### Likely follow-up questions

- **Q:** Why do Bloom filters have no false negatives? **A:** Inserting a key always sets all its bits, and bits are never cleared, so a key that was inserted always finds its bits set.
- **Q:** How would you count distinct visitors over a sliding 7-day window? **A:** Keep one HLL per day and merge the last seven on demand; merging is just a register-wise maximum.
- **Q:** Why does count-min take the minimum rather than the average? **A:** Collisions only add to counters, so every counter overestimates. The minimum is the least-overestimated one.
- **Q:** What happens to a count-min sketch when the hour rolls over? **A:** Keep sketches per time bucket, such as per minute, and sum the buckets in the window, or decay counters over time.
