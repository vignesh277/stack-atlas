import React, { useState } from "react";
import { advance, fresh, names } from "./raft";
export default function RaftLab() {
  const [c, C] = useState(fresh),
    [id, I] = useState(0);
  const n = c.nodes[id];
  function act(kind: Parameters<typeof advance>[1]["kind"]) {
    C((old) => advance(old, { kind, id }));
  }
  return (
    <div className="lab-frame">
      <h3>Three-voter Raft cluster</h3>
      <p>
        Elect A, append an entry and replicate twice. Isolate A and append
        again. Elect B, append and replicate on the majority. Heal the links and
        replicate from B to see which entries survive.
      </p>
      <div className="raftNodes">
        {c.nodes.map((p, i) => (
          <button aria-pressed={id === i} key={i} onClick={() => I(i)}>
            <strong>
              {names[i]} · {p.up ? p.role : "stopped"}
            </strong>
            <span>
              Term {p.term} · Vote {p.vote === null ? "—" : names[p.vote]}
              {c.isolated === i ? " · isolated" : ""}
            </span>
            <span>
              Commit {p.commit} / Log {p.log.length}
            </span>
            <code>
              {p.log
                .map((e, k) => (k < p.commit ? "✓" : "○") + e.value)
                .join("  ") || "Empty log"}
            </code>
          </button>
        ))}
      </div>
      <div className="controls">
        <b>Node {names[id]}</b>
        <button disabled={!n.up} onClick={() => act("elect")}>
          Trigger election
        </button>
        <button
          disabled={!n.up || n.role !== "leader"}
          onClick={() => act("append")}
        >
          Append entry
        </button>
        <button
          disabled={!n.up || n.role !== "leader"}
          onClick={() => act("sync")}
        >
          Replicate / heartbeat
        </button>
        <button onClick={() => act("power")}>
          {n.up ? "Stop" : "Restart"} node
        </button>
        <button onClick={() => act("partition")}>
          {c.isolated === id ? "Heal links" : "Isolate node"}
        </button>
        <button onClick={() => C(fresh())}>Reset cluster</button>
      </div>
      <ol aria-live="polite">
        {c.events.slice(-5).map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <small>
        Fixed three-node membership. You trigger timeouts and RPC rounds
        manually. One round combines log-prefix repair and delivery. Applied
        state follows the known commit index immediately. No snapshots or disk
        failures.
      </small>
    </div>
  );
}
