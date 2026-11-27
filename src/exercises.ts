type Check = [call: string, expected: string];
export type Exercise = {
  title: string;
  prompt: string;
  starter: string;
  solution: string;
  hint: string;
  checks: Check[];
};

export const exercises: Exercise[] = [
  {
    title: "Look up a catalog item",
    prompt:
      "Write the read handler for a catalog on one host. Return (200, price) for a known product and (404, None) for an unknown one. A free item is a successful lookup.",
    starter:
      "def product_read(catalog, sku):\n    # catalog maps a product ID to its price in cents.\n    pass\n",
    solution:
      "def product_read(catalog, sku):\n    if sku in catalog:\n        return (200, catalog[sku])\n    return (404, None)\n",
    hint: "Use membership in the dictionary. A price of zero still belongs to an existing product.",
    checks: [
      ['product_read({"A": 499}, "A")', "(200, 499)"],
      ['product_read({"B": 0}, "B")', "(200, 0)"],
      ['product_read({}, "A")', "(404, None)"],
    ],
  },
  {
    title: "Budget for a database round trip",
    prompt:
      "Return the total latency in milliseconds for a catalog read. Add application work, both one-way network trips, and database work. Assume a connection already exists and the paths have equal latency.",
    starter: "def read_latency(app_ms, one_way_ms, db_ms):\n    pass\n",
    solution:
      "def read_latency(app_ms, one_way_ms, db_ms):\n    return app_ms + 2 * one_way_ms + db_ms\n",
    hint: "The SQL query crosses the link in one direction and its result crosses back.",
    checks: [
      ["read_latency(3, 2, 12)", "19"],
      ["read_latency(1, 0, 7)", "8"],
      ["read_latency(4, 1.5, 2)", "9"],
    ],
  },
  {
    title: "Route around unhealthy servers",
    prompt:
      "Take a list of (name, healthy) pairs and a zero-based request number. Round-robin across the healthy names in their original order. Return None if every server is unhealthy.",
    starter:
      "def route(servers, request_no):\n    healthy = [name for name, up in servers if up]\n    # Choose from the healthy pool.\n    pass\n",
    solution:
      "def route(servers, request_no):\n    healthy = [name for name, up in servers if up]\n    if not healthy:\n        return None\n    return healthy[request_no % len(healthy)]\n",
    hint: "Modulo wraps the request number around the pool. Check the empty pool before indexing.",
    checks: [
      ['route([("A", True), ("B", False), ("C", True)], 1)', '"C"'],
      ['route([("A", True), ("C", True)], 2)', '"A"'],
      ['route([("B", False)], 0)', "None"],
    ],
  },
  {
    title: "Size the application pool",
    prompt:
      "Each healthy instance sustains the same positive number of requests per second. Find the smallest instance count that can serve the target demand after a single instance fails. For a target of zero return zero.",
    starter: "def fleet_size(target_rps, per_server_rps):\n    pass\n",
    solution:
      "def fleet_size(target_rps, per_server_rps):\n    if target_rps == 0:\n        return 0\n    return (target_rps + per_server_rps - 1) // per_server_rps + 1\n",
    hint: "Round the number of required serving instances up to a whole number. Then reserve one spare.",
    checks: [
      ["fleet_size(200, 100)", "3"],
      ["fleet_size(201, 100)", "4"],
      ["fleet_size(0, 200)", "0"],
    ],
  },
  {
    title: "Resolve a shared session",
    prompt:
      "A browser presents a session ID to any application instance. The shared session store maps IDs to (user, expiry_time). Return the user while now is strictly before expiry. Missing and expired sessions return None.",
    starter:
      "def session_user(shared, session_id, now):\n    record = shared.get(session_id)\n    pass\n",
    solution:
      "def session_user(shared, session_id, now):\n    record = shared.get(session_id)\n    if record is None:\n        return None\n    user, expires = record\n    return user if now < expires else None\n",
    hint: "Treat equality with the expiry time as expired. Every app instance reads the same mapping.",
    checks: [
      ['session_user({"s": ("Mira", 15)}, "s", 14)', '"Mira"'],
      ['session_user({"s": ("Mira", 15)}, "s", 15)', "None"],
      ['session_user({}, "s", 2)', "None"],
    ],
  },
  {
    title: "Estimate cache-aside cost",
    prompt:
      "Every request looks in Redis. A miss also visits the database. Given request rate, hit fraction (0–1), and the two service latencies, return (mean_latency_ms, database_rps). Ignore queuing and cache-fill cost.",
    starter:
      "def cache_cost(rps, hit_fraction, cache_ms, db_ms):\n    miss_fraction = 1 - hit_fraction\n    pass\n",
    solution:
      "def cache_cost(rps, hit_fraction, cache_ms, db_ms):\n    misses = 1 - hit_fraction\n    return cache_ms + misses * db_ms, rps * misses\n",
    hint: "All requests pay the cache cost. Weight only the additional database work by the miss probability.",
    checks: [
      ["cache_cost(100, 0.75, 2, 20)", "(7, 25)"],
      ["cache_cost(20, 0, 2, 5)", "(7, 20)"],
      ["cache_cost(80, 1, 3, 100)", "(3, 0)"],
    ],
  },
  {
    title: "Read a price after writing it",
    prompt:
      'A write returns a committed log position. Choose "replica" when its applied position has reached the required position. Otherwise choose "primary" if the primary is reachable, or "wait" when no sufficiently fresh node is available.',
    starter: "def read_target(required, applied, primary_up):\n    pass\n",
    solution:
      'def read_target(required, applied, primary_up):\n    if applied >= required:\n        return "replica"\n    return "primary" if primary_up else "wait"\n',
    hint: "Compare the two positions before checking whether a primary is available.",
    checks: [
      ["read_target(22, 22, False)", '"replica"'],
      ["read_target(22, 19, True)", '"primary"'],
      ["read_target(22, 19, False)", '"wait"'],
    ],
  },
  {
    title: "Find the owner on a hash ring",
    prompt:
      "The nonempty ring contains (position, shard_name) pairs in sorted order. Return the first shard clockwise from a key position, including an exact match. Wrap to the first shard after the final position.",
    starter:
      "def owner(ring, key_position):\n    for position, shard in ring:\n        # Look for the first clockwise owner.\n        pass\n",
    solution:
      "def owner(ring, key_position):\n    for position, shard in ring:\n        if position >= key_position:\n            return shard\n    return ring[0][1]\n",
    hint: "Compare numeric positions first. Falling through the loop means the key wraps past the last owner.",
    checks: [
      ['owner([(12, "A"), (74, "B")], 15)', '"B"'],
      ['owner([(12, "A"), (74, "B")], 74)', '"B"'],
      ['owner([(12, "A"), (74, "B")], 81)', '"A"'],
    ],
  },
  {
    title: "Bound a retry budget",
    prompt:
      "A read may be retried only for HTTP 503, while at least one retry remains and the planned wait plus next attempt fit within the remaining deadline. Return True or False. All time values use milliseconds.",
    starter:
      "def retry(status, retries_left, remaining, wait, attempt):\n    pass\n",
    solution:
      "def retry(status, retries_left, remaining, wait, attempt):\n    return status == 503 and retries_left > 0 and wait + attempt <= remaining\n",
    hint: "The deadline includes backoff and processing together. An HTTP 404 is a final answer in this scenario.",
    checks: [
      ["retry(503, 1, 50, 10, 40)", "True"],
      ["retry(503, 2, 49, 10, 40)", "False"],
      ["retry(503, 0, 50, 10, 40)", "False"],
      ["retry(404, 2, 80, 10, 40)", "False"],
    ],
  },
  {
    title: "Translate an audience into peak demand",
    prompt:
      "Estimate peak catalog reads per second from daily active users, reads per user per day, and a peak-to-average multiplier. Round the final estimate up to whole requests. Assume 86,400 seconds per day.",
    starter:
      "from math import ceil\n\ndef peak_reads(users, reads_per_day, factor):\n    pass\n",
    solution:
      "from math import ceil\n\ndef peak_reads(users, reads_per_day, factor):\n    average_rps = users * reads_per_day / 86_400\n    return ceil(average_rps * factor)\n",
    hint: "Convert requests per day to requests per second before applying the peak multiplier.",
    checks: [
      ["peak_reads(1_000_000, 10, 4)", "463"],
      ["peak_reads(86_400, 1, 3)", "3"],
      ["peak_reads(0, 4, 2)", "0"],
    ],
  },
];

export function withChecks(source: string, exercise: Exercise) {
  const checks = exercise.checks
    .map(
      ([call, expected]) =>
        "    (" +
        JSON.stringify(call) +
        ", lambda: " +
        call +
        ", " +
        expected +
        "),",
    )
    .join("\n");
  return (
    source +
    "\n\n# Repeatable catalog exercise checks\n_passed = 0\n_cases = [\n" +
    checks +
    '\n]\nfor _label, _evaluate, _expected in _cases:\n    try:\n        _actual = _evaluate()\n        if _actual == _expected:\n            _passed += 1\n            print("PASS", _label)\n        else:\n            print("FAIL", _label, "expected", repr(_expected), "got", repr(_actual))\n    except Exception as _error:\n        print("FAIL", _label, type(_error).__name__, str(_error))\nprint(f"{_passed}/{len(_cases)} checks passed")\nraise SystemExit(0 if _passed == len(_cases) else 1)\n'
  );
}
