## The problem in plain words

Picture a librarian asked to keep a catalogue of every book in a city's bookshops up to date. They can't visit every shop at once, and they mustn't crowd any single shop: the owner allows one visit every couple of minutes. They keep a list of shops to visit, note which books they've already recorded, revisit busy shops more often than quiet ones, and learn to recognise the same book under different covers.

The catalog team wants exactly this for the web. To keep product specifications and supplier prices fresh, they want to crawl about one billion supplier and marketplace pages a month. That is roughly 386 pages every second, around the clock. Done carelessly, the crawler will hammer small supplier sites until they block it, waste most of its budget re-downloading duplicate pages, and get trapped in calendars and filters that generate endless URLs.

A crawler looks simple: fetch a page, find links, repeat. At scale it is three systems at once: a **scheduler** that decides what to fetch next while respecting each site's limits, a **deduplication** system for URLs and content, and a **storage** pipeline for raw pages. The trace explorer below follows one URL through the crawler and shows how a crawler trap fills the queue, and the Python exercise has you normalise URLs so duplicates can be detected.

## Key terms

- **URL frontier** — The crawler's to-do list: every discovered URL waiting to be fetched, with a priority.
- **Politeness** — Limiting how often the crawler contacts each host, usually one connection at a time with a delay between requests.
- **robots.txt** — A file at the root of each site saying which paths crawlers may fetch. RFC 9309 standardises it.
- **URL normalisation** — Rewriting equivalent URLs into one form, such as lowercasing the host and removing `#fragments`, so they compare equal.
- **Seen-URL set** — The record of every URL already queued or fetched, used to avoid fetching the same URL twice.
- **Content fingerprint** — A hash of a page's content used to detect duplicate or near-duplicate pages at different URLs. SimHash is a common choice.
- **Crawler trap** — A site structure that generates an unlimited number of URLs, such as a calendar with a "next month" link that never ends.

## How it works, step by step

### Requirements and estimates

The crawler must fetch about 1 billion pages a month, respect robots.txt and per-host rate limits, avoid duplicate fetches, store raw pages for parsing jobs, and revisit pages according to how often they change.

- Throughput: `1,000,000,000 / (30 × 86,400 s) ≈ 386` pages per second on average, so plan for about twice that at peak.
- Bandwidth: at 100 KB per page, `386 × 100 KB ≈ 39 MB/s`, or roughly 310 Mbit/s.
- Storage: `1 billion × 100 KB = 100 TB` of raw pages a month, before compression. HTML typically compresses severalfold.

### 1. The frontier: priority and politeness

The frontier has two jobs that pull in different directions: fetch the most important pages first, and never fetch too quickly from any one host. A common design splits it into two layers:

1. **Front queues by priority.** New URLs are scored by importance (how many pages link to them, how often they changed before, how valuable the supplier is) and placed into priority queues.
2. **Back queues by host.** URLs move from the front queues into per-host queues. Each host has exactly one queue, and a heap records the earliest time each host may be contacted again.
3. **Fetcher selection.** A fetcher thread takes the host whose next-allowed time has passed, pops one URL from its queue, and after the fetch sets that host's next-allowed time to `now + crawl delay`.

Because politeness state lives with each host's queue, partition the frontier across machines by **hash of host**. Then one machine owns all of a host's URLs and can enforce its limit without coordination.

### 2. Fetching

Before fetching from a new host, the fetcher downloads and caches its `robots.txt`, refreshing it periodically, and skips disallowed paths. DNS lookups are cached too; resolving the same hostname for every page would make the DNS resolver a bottleneck.

The fetcher sets a clear user agent with contact details, follows a limited number of redirects, sets timeouts, and caps the download size so a 2 GB file disguised as a web page can't stall a thread. It sends `If-Modified-Since` or `If-None-Match` when revisiting, so unchanged pages cost only a `304 Not Modified` response.

### 3. Storing and parsing

Raw responses go to object storage, keyed by URL hash and fetch time, with metadata such as status code, headers and content fingerprint in a database. Parsing runs as a separate job that reads stored pages. That way a parser bug can be fixed and the pages re-parsed without re-crawling anything.

### 4. Deduplicating URLs

Extracted links are first **normalised**:

1. Lowercase the scheme and host.
2. Remove the default port (80 for http, 443 for https).
3. Drop the `#fragment`, which never reaches the server.
4. Use `/` for an empty path.
5. Optionally strip known tracking parameters, such as `utm_source`.

Then the crawler checks the seen-URL set. With billions of URLs, this set is usually a Bloom filter in memory, which quickly answers "definitely new" for most URLs, backed by a key-value store for confirmation. A Bloom filter false positive means a new URL is wrongly skipped, which is acceptable for a crawler at a low rate.

### 5. Deduplicating content

The same page often appears at many URLs: with and without `www`, with session IDs, or as print versions. An exact hash of the content catches byte-identical copies. **SimHash** produces fingerprints where similar documents differ in only a few bits, so pages that differ only by a timestamp or ad block are detected as near-duplicates and not processed again.

### 6. Recrawling

Pages change at very different rates. A supplier's price list may change daily; an "about us" page, yearly. The scheduler tracks how often each page changed on previous visits and schedules the next visit accordingly, with limits on minimum and maximum intervals. The monthly budget then goes to pages likely to have changed.

### 7. Escaping traps

Cap the URL depth from the site's entry point, cap the number of URLs per host per crawl, and lower the priority of URL patterns that keep producing new pages without new content. Calendars, infinite filter combinations and session IDs in URLs are the usual culprits.

## Worked example

Each supplier allows one request every 2 seconds, which is 0.5 pages per second per host.

- Hosts needed in flight: `386 / 0.5 = 772` hosts crawled concurrently.
- Fetch speed doesn't change this. Even if a fetch takes only 500 ms, the 2-second delay caps each host at 0.5 pages per second, so throughput depends on how many hosts are in flight.

| Hosts in flight | Pages per second | Pages per month |
|---|---|---|
| 200 | 100 | 259 million |
| 500 | 250 | 648 million |
| 772 | 386 | 1.0 billion |
| 1,500 | 750 | 1.94 billion |

The simulation further down uses this model; find the smallest number of hosts that reaches 386 pages per second.

Now the seen-URL Bloom filter. Five billion URLs at 10 bits per URL is `5 × 10⁹ × 10 bits = 50 Gbit ≈ 6.25 GB`, with about 0.8% false positives, small enough to fit in memory across a few frontier machines. Storing the full URLs, averaging about 80 bytes, would need 400 GB.

## How real systems do it

- **Apache Nutch**: An open-source, Hadoop-based crawler that runs in batches: generate a fetch list, fetch, parse, then update its CrawlDB of known URLs and their scores.
- **StormCrawler**: Builds on Apache Storm for continuous, low-latency crawling, using URL partitioning by host or domain to enforce politeness.
- **Heritrix**: The Internet Archive's crawler, designed for archival crawling, with per-host queues, robots.txt handling and extensive trap-avoidance rules.
- **Common Crawl**: A public project that publishes monthly web crawls of several billion pages in WARC format, a standard archival file format for raw HTTP responses.
- **Googlebot**: Google documents that it adjusts its crawl rate per site based on how quickly the server responds and on errors, slowing down when a site struggles.

## Edge cases and misconceptions

- **Misconception:** More fetcher threads mean a faster crawl. **Reality:** Politeness limits each host, so throughput depends on how many *different hosts* you can keep busy at once.
- **Edge case:** One huge supplier has 50 million pages and allows one request every 2 seconds. A full crawl takes `50,000,000 × 2 s ≈ 3.2 years`. Prioritise its important pages, use sitemaps, or arrange a data feed with the supplier.
- **Edge case:** A site returns `200 OK` with a "page not found" message (a soft 404). Detect it from content patterns, or it pollutes the index.
- **Misconception:** URL deduplication catches duplicate content. **Reality:** The same content appears at many different URLs. You need content fingerprints too.
- **Edge case:** Normalising too aggressively, such as lowercasing paths or removing all query parameters, merges pages that are genuinely different. Only apply rules that are safe for every site, and add per-site rules when needed.

## Explaining it in an interview

At 1 billion pages a month, about 386 per second, the binding constraint is politeness, so I design around the frontier. URLs are scored into priority queues, then moved into per-host queues with a heap of next-allowed times, and the frontier is partitioned by host hash so each machine enforces its own hosts' limits. Fetchers cache DNS and robots.txt, use conditional requests on revisits, and write raw pages to object storage, with parsing as a separate, replayable job. Extracted links are normalised and checked against a Bloom-filter-backed seen-URL set, SimHash catches near-duplicate content, a change-rate model schedules recrawls, and depth and per-host caps stop traps.

### Likely follow-up questions

- **Q:** How do you avoid two machines crawling the same host? **A:** Assign each host to exactly one frontier partition by hashing the hostname, so its queue and timing live in one place.
- **Q:** How do you handle a site that starts returning errors? **A:** Back off exponentially for that host, pause it after repeated failures, and retry later, rather than continuing at full rate.
- **Q:** Why store raw pages instead of only the extracted data? **A:** Parsing rules change. Raw pages let you re-extract without re-crawling, which would cost time and the sites' goodwill.
- **Q:** How do you prioritise newly discovered suppliers? **A:** Give new hosts a starting priority boost and a small crawl budget, then adjust based on how valuable and how frequently changing their pages turn out to be.
