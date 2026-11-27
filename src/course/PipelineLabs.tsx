import React, { useState } from "react";
import { emptyGPU, emptyQueue, gpuTick, queueTick, submit } from "./pipelines";
export function QueueLab() {
  const [q, Q] = useState(emptyQueue),
    [rate, R] = useState(6),
    [workers, W] = useState(2),
    [bad, B] = useState(false);
  return (
    <div className="lab-frame">
      <h3>Broker workbench</h3>
      <p>
        Advance one second to publish messages and let workers process them.
        Watch a poison message pass through the retry limit.
      </p>
      <div className="controls">
        <label>
          Arrivals/s{" "}
          <input
            type="number"
            min="0"
            max="30"
            value={rate}
            onChange={(e) =>
              R(Math.max(0, Math.min(30, Math.floor(+e.target.value))))
            }
          />
        </label>
        <label>
          Workers{" "}
          <input
            type="number"
            min="0"
            max="10"
            value={workers}
            onChange={(e) =>
              W(Math.max(0, Math.min(10, Math.floor(+e.target.value))))
            }
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={bad}
            onChange={(e) => B(e.target.checked)}
          />{" "}
          Every fifth ID fails
        </label>
      </div>
      <div className="metrics">
        <b>
          {q.pending.length}/30<small>Broker depth</small>
        </b>
        <b>
          {q.done}
          <small>Processed</small>
        </b>
        <b>
          {q.dead}
          <small>Dead-letter queue</small>
        </b>
      </div>
      <p>
        t = {q.time}s · {q.retries} requeues · {q.throttled} arrivals
        backpressured
      </p>
      <p>
        Waiting IDs ·{" "}
        {q.pending
          .slice(0, 10)
          .map((m) => "#" + m.id + " (" + m.tries + " attempts)")
          .join(", ") || "Empty"}
      </p>
      <div className="controls">
        <button onClick={() => Q(queueTick(q, rate, workers, bad))}>
          Advance 1 second
        </button>
        <button onClick={() => Q(emptyQueue())}>Reset broker</button>
      </div>
      <small>
        Arrivals precede consumption each second. A worker can attempt two
        messages per tick. Failures requeue at the tail or move to the
        dead-letter queue after three attempts. A full queue rejects new
        arrivals.
      </small>
    </div>
  );
}
export function InferenceLab() {
  const [g, G] = useState(emptyGPU),
    [batch, B] = useState(2);
  const all = [...g.active, ...g.done],
    tokens = all.reduce((s, j) => s + j.generated, 0);
  return (
    <div className="lab-frame">
      <h3>GPU scheduling workbench</h3>
      <p>
        Enqueue several prompts, then advance the scheduler. Watch the request
        queue, batch membership, KV use and token delivery times.
      </p>
      <div className="controls">
        <button onClick={() => G(submit(g))}>Enqueue prompt</button>
        <label>
          Batch limit{" "}
          <select value={batch} onChange={(e) => B(+e.target.value)}>
            {[1, 2, 3, 4].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button onClick={() => G(gpuTick(g, batch))}>Step GPU</button>
        <button onClick={() => G(emptyGPU())}>Reset GPU</button>
      </div>
      <div className="metrics">
        <b>
          {g.queue.length}
          <small>Waiting</small>
        </b>
        <b>
          {g.active.length}
          <small>Active on GPU</small>
        </b>
        <b>
          {g.active.reduce((s, j) => s + 8 + j.generated, 0)}/48
          <small>KV tokens in use</small>
        </b>
      </div>
      <p>
        t = {g.time} ms · {tokens} tokens emitted ·{" "}
        {g.time ? Math.round((1000 * tokens) / g.time) : 0} output tokens/s
        since reset
      </p>
      <ul>
        {all.slice(-8).map((j) => (
          <li key={j.id}>
            Request {j.id} · {j.generated}/4 tokens · first token{" "}
            {(j.first ?? g.time) - j.arrival} ms ·{" "}
            {j.finish === null
              ? "decoding"
              : "completed in " + (j.finish - j.arrival) + " ms"}
          </li>
        ))}
      </ul>
      <small>
        Eight prompt tokens, four output tokens and twelve reserved KV slots per
        admitted request. One prefill batch takes 20 ms and emits the first
        token; each decode batch takes 5 ms and emits one token per active
        request. Prefill and decode do not overlap. Fixed synthetic timings
        exclude network and model loading.
      </small>
    </div>
  );
}
