import React, { useState } from "react";
import {
  acceptedCount,
  advanceSchedule,
  nextAction,
  startSchedule,
  type Policy,
  type Shopper,
} from "./reservations";
export function ReservationLab() {
  const [policy, P] = useState<Policy>("blind"),
    [opening, O] = useState(2),
    [history, H] = useState(() => [startSchedule()]);
  const current = history[history.length - 1],
    accepted = acceptedCount(current),
    balanced = current.stock + accepted === current.opening;
  function reset(p: Policy, n: number) {
    P(p);
    O(n);
    H([startSchedule(n)]);
  }
  return (
    <div className="lab-frame">
      <h3>Interleave two reservations</h3>
      <p>
        Let A and B both read before either writes. Predict the final stock,
        then finish both attempts. Run the same schedule with the version check
        enabled.
      </p>
      <div className="controls">
        <label>
          Write policy{" "}
          <select
            value={policy}
            onChange={(e) => reset(e.target.value as Policy, opening)}
          >
            <option value="blind">Blind absolute write</option>
            <option value="versioned">Compare version and write</option>
          </select>
        </label>
        <label>
          Opening stock{" "}
          <select
            value={opening}
            onChange={(e) => reset(policy, +e.target.value)}
          >
            <option value={1}>1 unit</option>
            <option value={2}>2 units</option>
          </select>
        </label>
      </div>
      <div className="metrics">
        <b>
          {current.stock}
          <small>Remaining stock</small>
        </b>
        <b>
          v{current.version}
          <small>Database version</small>
        </b>
        <b>
          {accepted}
          <small>Accepted reservations</small>
        </b>
      </div>
      <div className="raftNodes">
        {([0, 1] as Shopper[]).map((i) => {
          const attempt = current.attempts[i],
            name = i === 0 ? "A" : "B",
            action = nextAction(current, i);
          return (
            <div key={i}>
              <strong>Shopper {name}</strong>
              <p>
                {attempt.status} ·{" "}
                {attempt.stock === null
                  ? "No saved read"
                  : "Read " + attempt.stock + " at v" + attempt.version}
              </p>
              <button
                disabled={!action}
                onClick={() =>
                  H((old) => [
                    ...old,
                    advanceSchedule(old[old.length - 1], i, policy),
                  ])
                }
              >
                {action === "write"
                  ? "Submit write"
                  : attempt.status === "conflict"
                    ? "Reread stock"
                    : "Read stock"}{" "}
                · {name}
              </button>
            </div>
          );
        })}
      </div>
      <div className="feedback" role="status">
        <b>{balanced ? "Inventory balances" : "Invariant broken"}</b>
        <p>
          {current.stock} remaining + {accepted} accepted ={" "}
          {current.stock + accepted}. Opening stock was {opening}.
        </p>
      </div>
      <ol>
        {current.events.map((msg, i) => (
          <li key={i}>{msg}</li>
        ))}
      </ol>
      <div className="controls">
        <button
          disabled={history.length === 1}
          onClick={() => H(history.slice(0, -1))}
        >
          Undo last step
        </button>
        <button onClick={() => reset(policy, opening)}>Restart schedule</button>
      </div>
      <small>
        Each action is atomic in this model. Two shoppers each request one unit.
        Changing a setting starts a new schedule. Network retries and
        cancellations are excluded.
      </small>
    </div>
  );
}
