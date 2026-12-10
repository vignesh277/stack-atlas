## The problem in plain words

If you ask a taxi dispatcher for "the nearest cab", they don't measure the distance to every cab in the country. They look at the map grid square you're in, glance at the squares around it, and pick from the few cabs there. The grid turns a question about distances into a question about which squares to look in.

The shop now offers "pick up today". A shopper in Bengaluru opens a product page and wants stores within 3 km that have the item in stock. There are 40,000 stores worldwide and 300 million store-and-SKU stock records. Computing the distance from the shopper to all 40,000 stores on every page view would work at first, but at 5,000 page views per second it means 200 million distance calculations a second, most of them for stores on other continents.

There is a second difficulty. Store locations almost never change, but stock levels change constantly. A good design indexes the slow-changing location data for fast geographic lookup and checks the fast-changing stock data only for the handful of nearby candidates. The trace explorer below shows the lookup, including what goes wrong at a cell boundary, and the Python exercise has you filter candidates by true distance.

## Key terms

- **Geohash** — A short string that encodes a rectangular cell on the map. Longer strings mean smaller cells, and cells that share a prefix are nested.
- **Precision** — The number of characters in a geohash. Each character adds 5 bits and makes cells smaller.
- **Neighbour cells** — The 8 cells surrounding a given cell, needed because a nearby point can sit just across a boundary.
- **Quadtree** — A tree that splits a region into four quadrants, splitting crowded quadrants again, so dense cities get small cells and empty areas big ones.
- **Haversine distance** — The great-circle distance between two latitude and longitude points on a sphere.
- **Candidate set** — The stores returned by the cell lookup, before exact distance filtering and stock checks.

## How it works, step by step

### Requirements and estimates

Functional requirements:

1. Given a location, a radius and a SKU, return stores within the radius that have the SKU in stock, nearest first.
2. Store owners can open, close or move a store, which is rare.
3. Stock updates arrive continuously from point-of-sale systems.

Non-functional requirements: p99 latency under 100 ms for the search, location index updates visible within minutes, and stock no more than a few seconds stale for display. Checkout and reservation re-check stock authoritatively.

Rough numbers: 40,000 stores at about 100 bytes of location data each is 4 MB, which fits easily in memory on every search server. Stock records number 300 million and change thousands of times per second, so they live in the inventory service and its cache, not in the geo index.

### 1. Encode locations as geohashes

A geohash repeatedly halves the world. The first bit says whether the longitude is in the east or west half, the next bit whether the latitude is in the north or south half, and so on, alternating. Every 5 bits become one base-32 character.

Because each character adds 5 bits and they alternate starting with longitude, a geohash of length *p* gives longitude `⌈5p/2⌉` bits and latitude `⌊5p/2⌋` bits. At the equator:

| Length | Cell width | Cell height |
|---|---|---|
| 4 | 39.1 km | 19.5 km |
| 5 | 4.89 km | 4.88 km |
| 6 | 1.22 km | 0.61 km |
| 7 | 153 m | 153 m |

Cell *width* in kilometres shrinks with the cosine of latitude, because lines of longitude converge toward the poles. At 60° north, a length-5 cell is only about 2.4 km wide.

### 2. Store the index

For each store, compute its geohash at the chosen precision and keep a map from cell to stores:

```
"<cell A>" -> [store 118, store 2051]
"<cell B>" -> [store 77]
```

Because the data is small and rarely changes, each search server can hold the whole map in memory and reload it when stores change. Alternatively, store it in Redis or a database table indexed by geohash prefix.

### 3. Search the cell and its neighbours

1. Compute the shopper's geohash at the chosen precision.
2. Compute its 8 neighbours. Libraries do this directly from the string.
3. Collect all stores in those 9 cells. This is the candidate set.
4. Compute the exact haversine distance to each candidate and discard any beyond the radius.
5. Ask the inventory service, in one batched call, which of the remaining stores have the SKU in stock.
6. Sort by distance and return.

Why 9 cells? A shopper near the edge of their cell can be 200 metres from a store in the next cell. The 3×3 block extends at least one full cell in every direction from any point in the centre cell. So if each cell is at least as wide *and* as tall as the radius, every store within the radius is guaranteed to be in the block.

### 4. Choose the precision

Pick the **longest** geohash whose cells are still at least as large as the radius, measured at your most northerly or southerly market. Longer than that, and the block can miss nearby stores. Much shorter, and the candidate set grows large.

### 5. Handle density with quadtrees

A fixed grid treats central Mumbai and a rural district the same. If one cell in a city centre holds 900 stores, each search pulls 900 candidates. A **quadtree** splits any cell holding more than, say, 50 stores into four children, and keeps splitting until each leaf is small. Searches walk down to the leaves overlapping the search circle. It is an in-memory structure, which suits a dataset of this size.

## Worked example

A shopper in Bengaluru (about 13° N) searches a 3 km radius.

1. At 13° N, cell widths are about `cos 13° ≈ 0.97` of their equatorial size. Length-5 cells are about 4.76 km wide and 4.88 km tall, both at least 3 km. Length-6 cells are only about 1.19 km by 0.61 km, too small. So use **length 5**.
2. The 3×3 block covers about `3 × 4.76 = 14.3 km` by `3 × 4.88 = 14.6 km`, about 209 km².
3. If the city averages 0.3 stores per km², the block holds about 63 candidates.
4. The search circle covers `π × 3² ≈ 28 km²`, so about 8–9 stores survive the distance filter.
5. One batched stock call for those stores takes a few milliseconds from cache.

Total work: about 60 distance calculations and one stock call, instead of 40,000 distance calculations.

Now Oslo at 60° N with the same 3 km radius: length-5 cells are only about 2.4 km wide, which is less than 3 km, so the block could miss stores. Oslo needs length 4 (about 19.5 km by 19.5 km at that latitude), or a library such as H3 whose cells are a similar size everywhere. The simulation further down shows cell widths at the equator; the challenge asks you to repeat the calculation for Oslo.

## How real systems do it

- **PostGIS**: Adds geography types and GiST spatial indexes to PostgreSQL. `ST_DWithin(location, point, 3000)` finds rows within 3,000 metres using the index, which is often the simplest option when data already lives in PostgreSQL.
- **Redis**: `GEOADD` stores points using a 52-bit geohash-style score in a sorted set, and `GEOSEARCH ... BYRADIUS 3 km` returns members within a radius, sorted by distance if requested.
- **Elasticsearch / OpenSearch**: Support `geo_point` fields with `geo_distance` queries and geohash grid aggregations for map displays.
- **Uber's H3**: A hierarchical grid of hexagonal cells that are nearly uniform in size worldwide. All six neighbours of a hexagon are the same distance away, which simplifies radius searches.
- **Google's S2**: Projects the sphere onto a cube and orders cells along a space-filling curve, so a region can be covered by a small set of cell ID ranges.

## Edge cases and misconceptions

- **Misconception:** Searching only the shopper's own cell is good enough. **Reality:** Anyone near a cell edge misses stores just across it. Always include neighbours, or cover the search circle with cells.
- **Edge case:** The 180° meridian and the poles. Geohash neighbours wrap around correctly in good libraries, but naive string arithmetic doesn't. Use a tested library.
- **Misconception:** Two points whose geohashes share a long prefix are always close, and close points always share a long prefix. **Reality:** The first is true; the second is not. Two points a metre apart on either side of a major cell boundary can have completely different geohashes.
- **Edge case:** Stock is checked when results are shown, but has sold out by the time the shopper arrives. Show stock as approximate, and reserve the item at checkout.
- **Edge case:** Moving objects, such as delivery drivers updating every 4 seconds, change the problem. Location writes then dominate, so keep driver positions in an in-memory index keyed by cell with a short expiry, rather than in a database index.

## Explaining it in an interview

Store locations are small and almost static, so I keep a geohash-to-stores map in memory on every search server, at the longest precision whose cells still cover the search radius at our highest latitude: length 5 for 3 km in India. A query takes the shopper's cell and its 8 neighbours, filters candidates by haversine distance, then makes one batched stock check against the inventory cache for the few survivors and sorts by distance. Dense city centres use a quadtree, or a finer precision with more cells, so candidate sets stay small. Stock shown on the page is approximate, and reservation at checkout is authoritative.

### Likely follow-up questions

- **Q:** Why not just use PostGIS? **A:** For 40,000 stores it may well be the right answer. The in-memory approach matters when query volume or latency targets outgrow a single database.
- **Q:** How would you support a variable radius chosen by the shopper? **A:** Choose the precision per query from the radius, or index each store at several precisions and pick the matching map.
- **Q:** How do you rank by more than distance? **A:** Filter by distance first, then score the small candidate set by distance, stock level, opening hours and store rating.
- **Q:** What changes for drivers who move constantly? **A:** Driver locations go into an in-memory cell index with expiry, updated every few seconds, and the system queries the nearest cells and expands outward until it finds enough drivers.
