import argparse
import asyncio
import json
import math
from collections import Counter
from dataclasses import dataclass

import httpx


@dataclass
class Sample:
    status: str
    outcome: str
    elapsed_ms: float
    attempts: int
    cache: str


def p95(values):
    ordered = sorted(values)
    return round(ordered[math.ceil(len(ordered) * 0.95) - 1], 2) if ordered else None


async def run_load(client, rps: int, seconds: int, max_in_flight: int):
    clock = asyncio.get_running_loop().time
    pending = set()
    samples = []
    dispatched_late_ms = []
    dropped = 0

    async def send(index, scheduled):
        dispatched_late_ms.append((clock() - scheduled) * 1000)
        try:
            reply = await client.get(f"/products/{index % 100 + 1}")
        except httpx.RequestError as exc:
            sample = Sample("transport", type(exc).__name__, 0, 0, "unread")
        else:
            sample = Sample(str(reply.status_code), reply.headers.get("X-Lab-Outcome", "unknown"),
                            0, int(reply.headers.get("X-Enrichment-Attempts", 0)),
                            reply.headers.get("X-Cache", "unread"))
        sample.elapsed_ms = (clock() - scheduled) * 1000
        samples.append(sample)

    start = clock()
    for index in range(rps * seconds):
        scheduled = start + index / rps
        await asyncio.sleep(max(0, scheduled - clock()))
        # A late generator never buffers or bursts slots it already missed.
        if clock() - scheduled >= 1 / rps or len(pending) >= max_in_flight:
            dropped += 1
            continue
        task = asyncio.create_task(send(index, scheduled))
        pending.add(task)
        task.add_done_callback(pending.discard)
    await asyncio.gather(*pending)

    success = [row.elapsed_ms for row in samples if row.status == "200"]
    return {
        "offered_rps": rps,
        "offered_duration_seconds": seconds,
        "offered": rps * seconds,
        "sent": len(samples),
        "successful_per_offered_second": round(len(success) / seconds, 2),
        "generator_dropped": dropped,
        "dispatch_delay_p95_ms": p95(dispatched_late_ms),
        "statuses": Counter(row.status for row in samples),
        "outcomes": Counter(row.outcome for row in samples),
        "cache": Counter(row.cache for row in samples),
        "enrichment_attempts_reported": sum(row.attempts for row in samples),
        "error_pct_of_sent": round(100 * (len(samples) - len(success)) / len(samples), 2) if samples else None,
        "unsuccessful_pct_of_offered": round(100 * (rps * seconds - len(success)) / (rps * seconds), 2),
        "p95_all_sent_ms": p95(row.elapsed_ms for row in samples),
        "p95_success_ms": p95(success),
    }


async def main(args):
    limits = httpx.Limits(max_connections=args.max_in_flight, max_keepalive_connections=min(64, args.max_in_flight))
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8080", timeout=3, limits=limits, trust_env=False) as client:
        health = await client.get("/health")
        health.raise_for_status()
        for first in range(1, 101, 4):
            await asyncio.gather(*(client.get(f"/products/{pid}") for pid in range(first, first + 4)))
        result = await run_load(client, args.rps, args.seconds, args.max_in_flight)
        print(json.dumps({"profile": health.json()["profile"], **result}, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Send paced GET requests to the local reliability lab")
    parser.add_argument("--rps", type=int, default=180)
    parser.add_argument("--seconds", type=int, default=20)
    parser.add_argument("--max-in-flight", type=int, default=256)
    options = parser.parse_args()
    if min(options.rps, options.seconds, options.max_in_flight) < 1:
        parser.error("rate, duration and concurrency must be positive")
    asyncio.run(main(options))
