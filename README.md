# Stack Atlas

An interactive, local system design course. 112 lessons across 14 modules follow a product catalog from a single host to distributed systems, interview cases, and production exercises.

## Open the course

Open **dist/course.html** in a current Chrome, Edge, or Firefox browser. This portable build embeds the lesson application, diagrams, formulas, fonts, and Python exercise runtime. It can be copied as one file. Progress and drafts are saved in the browser when local storage is available. File and HTTP versions use separate browser storage.

## Run the development project

Use Node.js 24 and npm. From this folder:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Installation needs registry access on a fresh machine. The running course uses local assets and needs no account, backend, API key, or CDN. A regular local install enables React Flow in the playground, Tailwind compilation, and Monaco for Python exercises. The prebuilt portable edition uses a keyboard-accessible SVG canvas and highlighted text editor. Both execute Python in a dedicated worker.

```sh
npm run check
npm test
npm run build
npm run preview
```

The production build creates a static HTTP application at **dist/index.html** and a portable application at **dist/course.html**. The preview and development servers are local. Use the same origin between study sessions to retain progress.

## Study and experiment

- Select a lesson from the curriculum. Use **/** to focus search. Bookmark a lesson to find it under **Saved**.
- Use **Play trace** or the individual steps. Select a component and choose **Disable**. In the load-balancing lesson, compare routing before and after health checks update.
- Change parameters in the lesson's simulation. Inspect its assumptions and compare both sides of a design decision.
- Edit the Python exercise and run its checks. Each exercise includes an example, hint, and worked implementation. You can stop a run or download the code with its checks.
- Open the chat, notifications, search autocomplete, or file storage case. Use **Practical implementation** to start its 45-minute mock, save design notes, and review a worked answer.
- In **Playground**, drag or click components to add them. Select a source, choose a destination, and add a directed connection. Edit capacity, latency, and availability, save a named design, or export SVG.
- Finish by evaluating a catalog at 160 reads per second through each single-app failure. The consistency explanation uses a self-review rubric. Use **Mark lesson complete** to record your progress.
- In **Build and Operate**, download the catalog API lab. Run FastAPI, PostgreSQL, and Valkey with Docker Compose, then compare five fault and protection profiles. The [lab guide](reliability-lab/README.md) includes the load test, architecture decision record, and runbook exercises.

## Course models

The product catalog, exercises, numbers, and visual explanations are original course material. Some lessons link to protocol specifications, research papers, or project documentation.

Traces use fixed illustrative durations. The playground models two seconds of overlapping steady or bursty traffic, paced service starts, bounded per-component queues, deadlines, and cache warm-up or flush. It reports successful p95/p99, failure causes, and pool and cache activity. Specialized experiments model pool contention, balancing, cache expiry, lag, movement on a hash ring, and retry budgets separately. Their assumptions appear beside their controls.

## Published modules

| Module | Lessons | Topics |
|---|---:|---|
| Single server to distributed system | 10 | Scaling foundations, failure injection, architecture playground |
| Networking and backend fundamentals | 14 | DNS, transport protocols, WebSockets, gRPC deadlines, event loops, rate limiting, API design, service discovery, gateways and CDNs |
| Database internals | 10 | B-trees, LSM, WAL recovery, MVCC, query plans, HNSW, IVF, hybrid retrieval, Bloom filters and sketches |
| Distributed systems | 10 | Quorums, Raft, CAP, PACELC, consistency models, logical clocks, fencing, 2PC/sagas/outbox and leaderless replication |
| Software architecture | 11 | Modularity, architecture styles, risk, fitness functions and decision records |
| Caching and freshness | 5 | Coalescing, version fences, write policies, L1/L2, negative caching and CDC |
| Messaging and streaming | 6 | Redelivery, offsets, batch rollups, event-time windows, reprocessing, event sourcing and CQRS |
| Reliability engineering | 9 | Error budgets, recovery, breakers, bulkheads, degradation, queueing, fan-out, regional failover, and release safety |
| Advanced design cases | 18 | URL shortening, feeds, inference, proximity search, web crawling, and timed mocks for chat, notifications, autocomplete and file sync |
| Data modeling and transaction correctness | 7 | Historical facts, atomic checkout, lost updates, snapshots, write skew, record evolution and choosing a data model |
| Security engineering | 4 | Authorization, token validation, delegated access and workload identity |
| Code and engineering practice | 3 | Refactoring, test design and review exercises |
| Build and operate | 1 | Catalog API, controlled load, failure injection, ADR and recovery runbook |
| Observability | 4 | RED/USE, histograms, OpenTelemetry tracing, burn-rate alerts and structured logging |

Every lesson includes a numerical problem and a design prediction checked against a stated model. Written trade-off explanations use a self-review prompt.

## Project structure

- `src/course/` contains the module catalog, deep-dive explanations, lesson scenarios, state machines and assessment models.
- `src/content.ts`, `src/exercises.ts` and `src/Comparisons.tsx` contain the curriculum, Python problems, and paired design studies.
- `src/model.ts` and `src/labModels.ts` implement the deterministic models.
- `src/App.tsx`, `src/Visuals.tsx`, `src/Labs.tsx` and `src/Playground.tsx` connect the content, visualizations and workspace.
- `public/vendor` contains Mermaid and KaTeX distributions and licenses. `public/runtime` contains CPython WebAssembly, the standard library, worker, and license information.
- Tests cover request routing, capacity, failures, caching, replication, hashing, capstone requirements, server-rendered lesson routes, and each Python starter and solution in the shipped interpreter.
