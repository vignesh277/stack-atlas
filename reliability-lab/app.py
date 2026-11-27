import asyncio
import json
import os
import random
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Annotated

import asyncpg
from fastapi import FastAPI, Path, Request
from fastapi.responses import JSONResponse
from redis.asyncio import Redis
from redis.asyncio.retry import Retry
from redis.backoff import NoBackoff
from redis.exceptions import RedisError


@dataclass(frozen=True)
class Profile:
    inject_faults: bool = False
    request_seconds: float = 2.0
    attempt_seconds: float = 1.0
    retries: int = 0
    max_in_flight: int = 0


PROFILES = {
    "healthy": Profile(),
    "slow": Profile(inject_faults=True),
    "deadline": Profile(True, 0.18, 0.09),
    "retry": Profile(True, 0.18, 0.09, retries=1),
    "bounded": Profile(True, 0.18, 0.09, retries=1, max_in_flight=8),
}


class TransientFailure(Exception):
    pass


@dataclass
class RequestWork:
    cache: str = "unread"
    attempts: int = 0

    def reply(self, status: int, outcome: str, **data):
        headers = {
            "X-Lab-Outcome": outcome,
            "X-Cache": self.cache,
            "X-Enrichment-Attempts": str(self.attempts),
        }
        if outcome == "shed":
            headers["Retry-After"] = "1"
        return JSONResponse({"outcome": outcome, **data}, status, headers=headers)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.profile_name = os.getenv("LAB_PROFILE", "healthy")
    app.state.profile = PROFILES[app.state.profile_name]
    app.state.in_flight = 0
    async with asyncpg.create_pool(
        os.environ["DATABASE_URL"], min_size=2, max_size=12, command_timeout=1
    ) as db:
        await db.execute("""
            CREATE TABLE IF NOT EXISTS products (
                id integer PRIMARY KEY,
                name text NOT NULL,
                price_cents integer NOT NULL CHECK (price_cents >= 0)
            );
            INSERT INTO products (id, name, price_cents)
            SELECT id, 'Product ' || id, 100 + id FROM generate_series(1, 100) AS seed(id)
            ON CONFLICT (id) DO NOTHING;
        """)
        async with Redis.from_url(
            os.environ["CACHE_URL"], decode_responses=True,
            socket_timeout=0.03, socket_connect_timeout=0.03,
            retry=Retry(NoBackoff(), 0),
        ) as cache:
            app.state.db, app.state.cache = db, cache
            yield


app = FastAPI(title="Catalog reliability lab", lifespan=lifespan)


async def find_product(state, product_id: int, work: RequestWork):
    key = f"atlas-lab:product:{product_id}"
    work.cache = "miss"
    try:
        async with asyncio.timeout(0.03):
            cached = await state.cache.get(key)
            if cached is not None:
                product = json.loads(cached)
                work.cache = "hit"
                return product
    except (RedisError, TimeoutError, ValueError):
        work.cache = "bypass"

    row = await state.db.fetchrow(
        "SELECT id, name, price_cents FROM products WHERE id = $1", product_id
    )
    if row is None:
        return None
    product = dict(row)
    if work.cache == "miss":
        try:
            async with asyncio.timeout(0.03):
                await state.cache.set(key, json.dumps(product), ex=300)
        except (RedisError, TimeoutError):
            work.cache = "bypass"
    return product


async def simulate_enrichment(product_id: int, attempt: int, inject_faults: bool):
    bucket = product_id % 10
    delay = 0.35 if inject_faults and bucket < 4 else 0.02
    await asyncio.sleep(delay)
    if inject_faults and bucket in (4, 5) and attempt == 1:
        raise TransientFailure
    return {"related_id": product_id % 100 + 1}


async def enrich(product_id: int, profile: Profile, work: RequestWork):
    for attempt in range(1, profile.retries + 2):
        work.attempts = attempt
        try:
            async with asyncio.timeout(profile.attempt_seconds):
                return await simulate_enrichment(product_id, attempt, profile.inject_faults)
        except (TimeoutError, TransientFailure):
            if attempt > profile.retries:
                raise
        await asyncio.sleep(random.uniform(0.010, 0.025))


@app.get("/health")
async def health():
    return {"profile": app.state.profile_name}


@app.get("/products/{product_id}")
async def product(request: Request, product_id: Annotated[int, Path(ge=1, le=2_147_483_647)]):
    state = request.app.state
    profile = state.profile
    work = RequestWork()
    try:
        async with asyncio.timeout(profile.request_seconds):
            try:
                item = await find_product(state, product_id, work)
            except TimeoutError:
                return work.reply(504, "catalog_timeout")
            except (asyncpg.PostgresError, OSError):
                return work.reply(503, "catalog_unavailable")
            if item is None:
                return work.reply(404, "unknown_product")
            # This admission counter is owned by one event loop and one worker.
            if profile.max_in_flight and state.in_flight >= profile.max_in_flight:
                return work.reply(503, "shed")
            state.in_flight += 1
            try:
                related = await enrich(product_id, profile, work)
            except TransientFailure:
                return work.reply(503, "transient")
            except TimeoutError:
                return work.reply(504, "attempt_timeout")
            finally:
                state.in_flight -= 1
            return work.reply(200, "ok", product=item, enrichment=related)
    except TimeoutError:
        return work.reply(504, "request_deadline")
