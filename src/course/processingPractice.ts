import { code, dial } from "./unit.ts";
import { worked } from "./worked.ts";

export const processingPractice = [
  worked({
    slug: "batch-partitions",
    title: "Batch processing · Build a repeatable daily rollup",
    overview: "Aggregate hourly purchase logs into daily revenue per shop. Rebuild the same partition from a fixed input snapshot after a worker crashes or a bug is fixed.",
    why: "A retry can report revenue twice if it adds totals to a previously published output. A hot shop key can also leave most workers idle while one reducer runs.",
    inside: "Record an input manifest with exact source objects and the code version. Map events to (day, shop) and combine on the map side before shuffling by key. Reduce the partial sums, stage a complete output under a run ID, validate it and atomically replace the partition's published pointer.",
    operate: "Track input count, unique event count, bytes shuffled, longest task and output reconciliation. For a hot key, distribute partial sums across buckets and merge those sums in a second pass. Benchmark the extra shuffle cost.",
    failure: "A crash after some output files are written leaves staged data behind. Consumers still see the previous committed manifest. A retry can rebuild against the same inputs and publish once. Clean abandoned stages after a grace period.",
    trade: "Full replacement makes reruns easier to reason about. Incremental updates can reduce compute, but need an explicit event identity, a durable checkpoint and a recovery rule for partially applied changes.",
    terms: ["Shuffle", "Combiner", "Input manifest"],
    goals: ["Compute approximate shuffle volume", "Make reruns repeatable", "Diagnose a hot reducer"],
    actors: ["Immutable logs", "Map tasks", "Reduce tasks", "Output manifest"],
    normal: [[0, 1, "Scan snapshot", "Read only the input objects listed for this day."], [1, 2, "Shuffle", "Send combined subtotals by shop."], [2, 3, "Publish", "Point to validated, complete output files."]],
    variation: "Worker crashes while staging",
    alternate: [[2, 3, "Partial stage", "Some output files exist under an unpublished run ID."], [0, 1, "Repeat snapshot", "Retry with the original input manifest."], [2, 3, "Publish once", "Atomically switch the day pointer after validation."]],
    experiment: dial("Combined rows per mapper", "rows", 1, 500, 100, "Shuffle volume", "KiB", (rows) => 64 * rows / 16, "64 mappers each emit the selected number of combined rows at 64 bytes per row. Exclude framing and shuffle compression.", 300, "at most", 800, "Describe a workload where local combining yields little improvement."),
    quiz: ["Which rerun publishes a complete daily result without doubling totals?", ["Add the new totals to yesterday's output", "Publish a fresh staged partition from the same input snapshot", "Expose files as each reducer completes"], 1, "Replacing a complete partition keeps reruns isolated from previous output."],
    exercise: code("Combine per-shop subtotals", "Given (event_id, shop, cents) rows with exact duplicates, return a dictionary of totals by shop. Each event ID belongs to one event.", "combine(rows)", "seen = set()\ntotals = {}\nfor event, shop, cents in rows:\n    if event in seen:\n        continue\n    seen.add(event)\n    totals[shop] = totals.get(shop, 0) + cents\nreturn totals", [["combine([(1,'a',30),(2,'b',20),(1,'a',30),(3,'a',-10)])", "{'a':20,'b':20}"], ["combine([])", "{}"]], "Deduplicate before adding. A distributed job also needs deduplication across input partitions."),
    challenge: "One shop owns 60% of records. Design a two-stage salted aggregation. Give a measurement that would justify the second shuffle.",
    summary: "A repeatable batch run fixes its inputs and publishes output at one explicit boundary.",
  }),
  worked({
    slug: "event-time-windows",
    title: "Stream processing · Windows, watermarks, and late events",
    overview: "Compute five-minute purchase totals by event time. A phone goes offline at 10:03 and sends its purchase at 10:09. The first 10:00–10:05 result is already visible.",
    why: "Processing time can group old purchases into the wrong interval, and waiting for perfect completeness would make live results arrive indefinitely late.",
    inside: "Use half-open windows [start, end). A watermark estimates event-time progress. This lesson emits an initial total when the watermark reaches the window end. Until it reaches end plus allowed lateness, late events can revise the same window key. At or beyond that boundary route further arrivals to a late-event log. A sliding window can assign one event to several overlapping intervals, raising state and update work.",
    operate: "Track watermark lag, revision rate, late-event volume and retained state. Define behavior for idle partitions. Store window totals as keyed upserts with a monotonic version so an older revision cannot replace a newer one.",
    failure: "Adding a full revised total as a delta counts earlier purchases twice. Replaying the same event also double-counts unless its ID is deduplicated within the relevant retention horizon.",
    trade: "Longer allowed lateness captures more delayed events online. It retains more state and keeps published totals subject to change longer.",
    terms: ["Event time", "Tumbling window", "Watermark", "Allowed lateness"],
    goals: ["Assign events to half-open windows", "Predict accept, revise, or side output", "Explain the cost of sliding windows"],
    actors: ["Event source", "Window state", "Serving table", "Late log"],
    normal: [[0, 1, "10:03 event", "Assign the purchase to [10:00, 10:05)."], [0, 1, "Watermark 10:05", "Emit the initial aggregate."], [1, 2, "Upsert", "Publish the window total at revision 1."]],
    variation: "Arrivals on both sides of the cutoff",
    alternate: [[0, 1, "Watermark 10:09", "A 10:03 event arrives inside the five-minute grace period."], [1, 2, "Revise total", "Replace revision 1 with a recomputed value."], [1, 3, "Watermark 10:10", "Route a later arrival for the same window to the late log."]],
    experiment: dial("Allowed lateness", "minutes", 0, 30, 5, "Retained state bound", "KiB", (minutes) => 250 * Math.ceil((5 + minutes) / 5), "Five-minute tumbling windows, 250 KiB per occupied window and a steady watermark aligned with current event time after each advance. Count occupied open and grace-period windows at their maximum.", 12, "at most", 1000, "State what gives way if the watermark stalls while newer windows keep receiving data."),
    quiz: ["For [10:00, 10:05) with five minutes of grace, what happens to a 10:04 event at watermark 10:09?", ["Assign it to the 10:05 window", "Revise its 10:00 window", "Always send it to the late log"], 1, "The event timestamp selects the window and the watermark determines whether that window can still be revised."],
    exercise: code(
      "Publish and revise event-time window totals",
      "Replay ('event', id, timestamp, cents) and ('watermark', time) records with nonnegative integer timestamps and nondecreasing watermarks. Start at watermark zero. Return (upserts, late_ids). Each upsert is (window_start, full_total). Emit in start order when the watermark first reaches a populated window's end. Accept and emit corrections before end + grace, including the first event of a window that arrives during grace. Deduplicate accepted event IDs within a window. Route every arrival at or beyond the grace boundary to late_ids. Expire its state. Width is positive and grace is nonnegative.",
      "materialize(records, width, grace)",
      `watermark = 0
totals = {}
seen = {}
upserts, late = [], []
for kind, *values in records:
    if kind == 'watermark':
        previous, watermark = watermark, values[0]
        for start in sorted(totals):
            end = start + width
            if previous < end <= watermark:
                upserts.append((start, totals[start]))
            if watermark >= end + grace:
                del totals[start], seen[start]
        continue
    event_id, timestamp, cents = values
    start = timestamp // width * width
    end = start + width
    if watermark >= end + grace:
        late.append(event_id)
        continue
    window_ids = seen.setdefault(start, set())
    if event_id in window_ids:
        continue
    window_ids.add(event_id)
    totals[start] = totals.get(start, 0) + cents
    if watermark >= end:
        upserts.append((start, totals[start]))
return upserts, late`,
      [
        ["materialize([('event','a',4,10),('watermark',5),('event','b',2,8),('event','b',2,8),('watermark',10),('event','c',3,5)],5,5)", "([(0,10),(0,18)],['c'])"],
        ["materialize([('watermark',9),('event','a',1,4),('event','b',5,3),('watermark',10)],5,5)", "([(0,4),(5,3)],[])"],
        ["materialize([('event','a',5,3),('event','b',4,6),('watermark',12),('event','c',4,8)],5,0)", "([(0,6),(5,3)],['c'])"],
      ],
      "Apply a watermark to existing windows before processing the next event. Emit initial totals before expiring them, even when the watermark jumps over both boundaries.",
    ),
    challenge: "Trace arrivals (event time, watermark) of (4, 3), (2, 5), (5, 7), and (3, 10). Starting at zero state with width five and grace five, list upserts and late-log records. Then change to a five-minute sliding window every minute and explain which additional windows timestamp 4 belongs to.",
    summary: "Event time decides membership. Watermarks and lateness policy decide when results appear and how long they stay revisable.",
    supplement: ["Apache Beam · Windowing and late data", "https://beam.apache.org/documentation/programming-guide/#watermarks-and-late-data"],
  }),
  worked({
    slug: "reprocess-events",
    title: "Reprocessing · Recover, reconcile, and cut over",
    overview: "Discover that a live rollup ignored refunds for six hours. Replay retained events through the corrected logic while the live consumer continues to handle purchases.",
    why: "Resetting live offsets and writing corrected totals into the same table can mix old and new logic. A crash after a write and before a checkpoint can repeat a side effect.",
    inside: "Capture a high-water offset for each source partition. Replay from the required starting offsets or a compatible snapshot into a separate output version. Use stable event identity and keyed writes within the new version. Catch up to a recorded cutover barrier, reconcile with a trusted batch rollup, then promote the verified version through a single pointer. Stop the old publisher or keep it fenced to its old version.",
    operate: "Budget retention for discovery lag, replay and validation. Alert on offsets outside retention, mismatched totals and backfill lag. Save source offset ranges, code version and reconciliation output next to the run.",
    failure: "The sink may commit just before the consumer dies. The checkpoint still points at the earlier offset. Store the result and dedup marker atomically, or use an idempotent update with a monotonic source version, so the repeated event cannot count twice.",
    trade: "A parallel backfill keeps current data available and enables rollback at the cost of extra storage and I/O. A maintenance window can simplify cutover when the workload tolerates downtime.",
    terms: ["Replay barrier", "Idempotent sink", "Reconciliation"],
    goals: ["Size a catch-up run", "Identify an unsafe checkpoint boundary", "Plan cutover and rollback"],
    actors: ["Retained log", "Replay consumer", "Versioned sink", "Readers"],
    normal: [[0, 1, "Read through barrier", "Use recorded partition offsets to bound the replay."], [1, 2, "Stage + reconcile", "Build corrected totals under a fresh version."], [2, 3, "Promote", "Readers switch to validated data after catch-up."]],
    variation: "Crash after write",
    alternate: [[1, 2, "Commit event E", "Persist its contribution and identity together."], [0, 1, "Redeliver E", "The old checkpoint still includes that event."], [1, 2, "Skip duplicate", "The sink confirms E already contributed."]],
    experiment: dial("Replay throughput", "events/s", 100, 500, 140, "Seconds to catch up", "s", (rate) => Math.ceil(24000 / (rate - 80)), "Start 24,000 events behind while live arrivals add 80 events/s. Throughput is sustained, includes all replay work, and always exceeds arrivals in this range.", 160, "at most", 240, "Explain why a replay rate of 80 events/s cannot shrink the backlog."),
    quiz: ["What prevents a repeated event adding revenue twice after a crash?", ["An in-memory offset counter", "A higher replay throughput", "A durable dedup marker committed with the contribution"], 2, "A checkpoint and a side effect in separate systems can get out of sync."],
    exercise: code("Replay a range into a versioned sink", "Given (partition, offset, event_id, shop, cents) records, inclusive (first, last) offset bounds by partition, previous totals and already applied IDs, return (copied totals, updated applied IDs). Ignore partitions outside the barrier and offsets outside their interval. Each event ID identifies one logical event across retries. Leave the supplied state unchanged.", "replay(records, bounds, prior_totals, prior_ids)", "totals = dict(prior_totals)\napplied = set(prior_ids)\nfor partition, offset, event_id, shop, cents in records:\n    if partition not in bounds:\n        continue\n    first, last = bounds[partition]\n    if not first <= offset <= last or event_id in applied:\n        continue\n    totals[shop] = totals.get(shop, 0) + cents\n    applied.add(event_id)\nreturn totals, applied", [["replay([(0,1,'x','a',4),(0,2,'x','a',4),(1,1,'y','a',-3),(1,2,'z','b',8)],{0:(1,2),1:(1,1)},{},set())", "({'a':1},{'x','y'})"], ["replay([(0,2,'x','a',4),(1,2,'r','a',-3),(2,1,'q','b',2)],{0:(2,2),1:(1,2)},{'a':4},{'x'})", "({'a':1},{'x','r'})"], ["replay([],{}, {'a':5},{'x'})", "({'a':5},{'x'})"]], "In a real sink, commit the aggregate change and the new event identities together before advancing the checkpoint."),
    challenge: "Draw a cutover for two partitions while writes continue. State the exact offset vector checked before the pointer swap, how the new consumer starts above that barrier, and how you would roll back after ten minutes.",
    summary: "Replay is a new production write path. It needs versioned outputs, repeat-safe effects and a checked publication boundary.",
  }),
];
