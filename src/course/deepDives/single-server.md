## The problem in plain words

Imagine opening a neighborhood bakery. On day one, you do not rent three buildings for the counter, the ovens, and the pantry—you put the register, oven, and flour sacks in one room. Walking three steps from the counter to the shelf is fast, rent stays low, and you can watch every order from one spot.

An early online shop works the same way. Before running a fleet of servers, you need a reliable way to publish product pages and prices when a shopper requests `GET /products/42`. Putting the web application and its database on one machine—a **single-server architecture**—gives your team the smallest deployment to operate and a clear baseline for measuring where time actually goes.

The trade-off is simple: if power fails in that room, both the counter and the pantry go dark together. Understanding every stage of a request to one host—and what breaks when that host stops—sets up every scaling step that follows.

## Key terms

- **DNS (Domain Name System)** — The address book translating a hostname like `catalog.local` into the IP address a browser needs to connect.
- **Round-trip time (RTT)** — The time for a small packet to travel from the shopper's browser to your server and back.
- **TCP handshake** — The three-way exchange (`SYN`, `SYN-ACK`, `ACK`) that opens a reliable byte stream before data flows.
- **TLS (Transport Layer Security)** — The handshake and encryption layer behind HTTPS that proves server identity and protects requests in transit.
- **Connection reuse (keep-alive)** — Keeping an open TCP and TLS connection alive so later requests skip setup overhead.
- **Failure boundary** — The set of components that go offline together when one shared resource—power, OS, or disk—fails.

## How it works, step by step

Even with your whole shop on one machine, a shopper's first product lookup crosses several serial stages. Latency looks completely different on a cold visit versus a reused connection.

### 1. Cold visit: from URL bar to product JSON

When a shopper first visits `https://catalog.local/products/42`, the browser has neither an IP address nor an open encrypted channel. Five stages run in order:

1. **Resolve the hostname with DNS.** Missing browser and OS caches, the browser queries a DNS resolver for `catalog.local`. The resolver returns your host's IP address plus a TTL (time to live) saying how long clients may cache it.
2. **Open a TCP connection.** Using that IP, the browser performs a three-way TCP handshake with your catalog host. Because the client proceeds once `SYN-ACK` arrives, TCP setup costs about `1 × RTT`.
3. **Negotiate TLS.** Over TCP, the browser verifies your certificate and agrees on encryption keys. Modern TLS 1.3 finishes in `1 × RTT` (older TLS 1.2 needed `2 × RTT`).
4. **Send the HTTP request and read locally.** The browser sends `GET /products/42`. The web process validates the product ID and queries the co-located database over loopback or a Unix domain socket—skipping any external network hop.
5. **Return the response.** The app encodes the product name and price into JSON, attaches `200 OK` or `404 Not Found`, and writes the reply back across the encrypted stream.

> One host runs several logical components inside one physical failure boundary—trace the network path separately from the processes sharing hardware.

### 2. Warm visit: what vanishes on reuse

When the shopper clicks product 43 seconds later over an open HTTP/1.1 `keep-alive` or HTTP/2 connection:

- **DNS drops to 0 ms** because an open socket needs no fresh address lookup.
- **TCP and TLS drop to 0 ms** because the encrypted stream is already live.
- **Only the HTTP round trip and local lookup remain.** Toggle **DNS record cached** and **Reuse open connection** in the simulation further down to see setup time disappear.

### 3. Inside the host: isolation and failure

The web app and database are separate OS processes sharing CPU, RAM, disk I/O, and power. Colocation keeps local queries fast (often under 1 ms over a Unix socket), yet requires two safeguards from day one. First, expose only HTTPS (port 443), bind the database to `127.0.0.1` or a Unix socket, and keep database credentials off the client. Second, recognize that stopping the host takes down both app and database together—a cached DNS record still returns the IP while every connection times out. Ship automated backups to independent off-host storage and rehearse restores so you know your true recovery time.

## Worked example

Use the model from the simulation further down: a shopper at `RTT = 30 ms`, uncached DNS at `18 ms`, TCP and TLS at `1 × RTT` each, HTTP request-and-reply at `1 × RTT`, and `8 ms` of local catalog work.

```
T_cold = 18 + 30 + 30 + 30 + 8 = 116 ms
```

Compare local and distant shoppers across cold and warm visits:

| Scenario | DNS | TCP + TLS | HTTP RTT | Local work | Total |
|---|---|---|---|---|---|
| Cold visit (30 ms RTT) | 18 ms | 60 ms | 30 ms | 8 ms | 116 ms |
| Cached DNS, new connection (30 ms RTT) | 0 ms | 60 ms | 30 ms | 8 ms | 98 ms |
| Reused connection (30 ms RTT) | 0 ms | 0 ms | 30 ms | 8 ms | 38 ms |
| Cold visit (80 ms RTT) | 18 ms | 160 ms | 80 ms | 8 ms | 266 ms |
| Reused connection (80 ms RTT) | 0 ms | 0 ms | 80 ms | 8 ms | 88 ms |

At `30 ms` RTT, connection reuse cuts latency from `116 ms` to `38 ms` (**67% faster**) without touching SQL or app code. At `80 ms` RTT, setup work (`178 ms`) is two-thirds of the total cold wait.

The assessment dial simplifies cached-DNS cold requests to `3 × RTT + 10 ms`. At `RTT = 25 ms`, a cold request takes `85 ms` (under `100 ms`); at `35 ms`, it reaches `115 ms` with an unchanged server. If the host goes offline while DNS stays cached, DNS still succeeds and the connection hangs until timeout (`250 ms` in the lab, seconds in real browsers)—test this by disabling the catalog host in the explorer below.

## How real systems do it

Production single-host shops layer proven tools on one machine instead of exposing the app process directly:

- **NGINX or Caddy.** Terminates TLS (with automated Let's Encrypt certificates), serves static assets, and proxies dynamic requests to the app over localhost. Tuning `keepalive_timeout` and enabling HTTP/2 lets browsers reuse one TLS connection across concurrent catalog calls.
- **PostgreSQL or SQLite.** Local PostgreSQL typically listens on a Unix socket (`/var/run/postgresql`) to avoid TCP overhead, with `shared_buffers` sized carefully so RAM stays balanced with the app. SQLite runs inside the app process (using WAL mode for concurrent reads) until write contention outgrows a single file lock.
- **systemd and Linux cgroups.** Restarts crashed processes automatically and sets `MemoryMax` guardrails so a leaky app job cannot trigger the Linux OOM killer against the database.
- **pgBackRest or Litestream with object storage.** Streams WAL segments continuously to independent storage (Amazon S3, Backblaze B2), placing backups outside the host's failure boundary.
- **Cloudflare DNS or Route 53.** Serves authoritative A/AAAA records with configurable TTLs (often 60–300 s); resolver caching means DNS is an address directory, not instant failover.

## Edge cases and misconceptions

- **Misconception:** If DNS resolves `catalog.local`, the site is up. **Reality:** DNS only returns an IP; cached answers keep pointing at a powered-off host while connections time out.
- **Misconception:** One server cannot serve real production traffic. **Reality:** A modern NVMe host with local sockets and HTTP/2 reuse can serve hundreds to thousands of catalog reads per second; split tiers when measured contention, uptime targets, or hardware costs demand it.
- **Misconception:** Copying nightly backups to another folder on the same host protects your data. **Reality:** Both copies share the same disk and failure boundary; backups require independent storage and rehearsed restores.
- **Misconception:** Faster SQL is always the biggest latency win. **Reality:** On cold mobile visits over high-RTT links, DNS, TCP, and TLS dominate; TLS 1.3, keep-alive, and HTTP/2 often save far more time.
- **Edge case:** Noisy neighbors on one box. A photo-resizing job can saturate disk I/O or evict hot database pages from RAM, spiking catalog latency even when CPU looks normal.
- **Edge case:** Free items in the catalog handler. In the Python exercise at the end, a free product costs `0` cents; checking truthiness (`if price:`) falsely turns `(200, 0)` into `(404, None)`—check key membership explicitly.

## Explaining it in an interview

For a new product catalog, starting on one host with a reverse proxy, application process, and local database is often the right baseline: local queries skip network hops, operations stay simple, and you can record real request rates, latency percentiles, errors, and disk usage before scaling. Trace cold visits (DNS, TCP, TLS, HTTP, local read) separately from warm reused connections where setup drops to zero. Name the limits clearly: all processes share hardware and one failure boundary, so losing the host takes the shop offline even while DNS still resolves its IP. Harden it by exposing only HTTPS, binding the database locally, archiving backups to independent storage, and timing real restores.

### Likely follow-up questions

- **Q:** How do TLS 1.3 and HTTP/2 change the cold-connection math? **A:** TLS 1.3 cuts TLS setup from two round trips to one, saving a full RTT on cold visits, and HTTP/2 multiplexes concurrent product and asset requests over one TCP and TLS connection.
- **Q:** When would you scale vertically instead of splitting into multiple hosts? **A:** Scale vertically while bigger hardware stays economical, brief restarts are acceptable, and simplicity matters; split once app and database compete destructively for RAM/CPU or single-host downtime breaks your SLA.
- **Q:** If the host dies at 2 a.m., what sets downtime and data loss? **A:** Downtime (RTO) is detection plus provisioning plus restore time; data loss (RPO) is how far behind off-host backups lag—up to 24 hours for nightly dumps, or seconds to minutes with continuous WAL shipping.
- **Q:** Why not let the browser query the local database directly? **A:** That leaks credentials to untrusted clients, bypasses validation and authorization, and exposes internal tables to the internet; expose only the HTTPS API.
