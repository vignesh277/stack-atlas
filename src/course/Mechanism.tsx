import React, { useEffect, useId, useState } from "react";
import { Icon } from "../Icons";
import { Disclosure, Mermaid } from "../Visuals";
import { display } from "./Assessment";
import type { Unit } from "./unit";
import { QueueLab, InferenceLab } from "./PipelineLabs";
import { TreePages, RunView } from "./StorageViews";
import { ReservationLab } from "./ReservationLab";
import RaftLab from "./RaftLab";
export function Mechanism({ unit }: { unit: Unit }) {
  const m = unit.mechanism;
  const markerId = useId().replace(/[^a-z0-9]/gi, "");
  const [alt, V] = useState(false),
    [pos, S] = useState(0),
    [play, P] = useState(false);
  const hops = alt ? m.changed : m.normal,
    step = hops[pos];
  useEffect(() => {
    if (!play) return;
    if (pos === hops.length - 1) {
      P(false);
      return;
    }
    const t = setTimeout(() => S(pos + 1), 1300);
    return () => clearTimeout(t);
  }, [play, pos, hops.length]);
  const architecture = [
    "flowchart LR",
    ...m.actors.map((a, i) => "n" + i + '["' + a + '"]'),
    ...Array.from(
      new Set(
        [...m.normal, ...m.changed]
          .filter((h) => h[0] !== h[1])
          .map((h) => "n" + h[0] + " -->|" + h[2] + "| n" + h[1]),
      ),
    ),
  ].join("\n");
  const width = Math.max(460, m.actors.length * 115),
    xx = (n: number) => ((n + 0.5) * width) / m.actors.length;
  const sequence = [
    "sequenceDiagram",
    ...m.actors.map((a, i) => "participant n" + i + " as " + a),
    ...hops.map(
      (h) => "n" + h[0] + "->>n" + h[1] + ": " + h[3].replace(/[:;]/g, " "),
    ),
  ].join("\n");
  return (
    <>
      <section id="architecture">
        <div className="kicker">Visual architecture</div>
        <h2>Components and connections</h2>
        <Mermaid source={architecture} />
      </section>
      <section id="execution">
        <h2>Step-by-step execution</h2>
        <div className="studio">
          <div className="studiohead">
            <Icon name="route" />
            <b>Mechanism explorer</b>
          </div>
          <div className="controls mechanismControls">
            <label>
              Scenario{" "}
              <select
                value={alt ? "changed" : "normal"}
                onChange={(e) => {
                  V(e.target.value === "changed");
                  S(0);
                  P(false);
                }}
              >
                <option value="normal">Normal execution</option>
                <option value="changed">{m.variation}</option>
              </select>
            </label>
          </div>
          <div className="mechanismScroll diagramScroll" tabIndex={0} role="region" aria-label="Execution trace diagram">
            <svg
              viewBox={"0 0 " + width + " " + (74 + hops.length * 25)}
              style={{ minWidth: width }}
              role="img"
              aria-label={
                "Execution trace. " +
                m.actors[step[0]] +
                " to " +
                m.actors[step[1]] +
                ": " +
                step[3]
              }
            >
              <defs>
                <marker
                  id={markerId + "-active"}
                  markerUnits="userSpaceOnUse"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0 0.5 L6.5 3.5 L0 6.5 Z" fill="var(--accent)" />
                </marker>
                <marker
                  id={markerId + "-idle"}
                  markerUnits="userSpaceOnUse"
                  markerWidth="7"
                  markerHeight="7"
                  refX="6"
                  refY="3.5"
                  orient="auto"
                >
                  <path d="M0 0.5 L6.5 3.5 L0 6.5 Z" fill="var(--sub)" />
                </marker>
              </defs>
              {m.actors.map((a, i) => (
                <g key={a}>
                  <rect
                    x={xx(i) - 50}
                    y="6"
                    width="100"
                    height="26"
                    rx="5"
                    fill={step[1] === i ? "var(--tint)" : "var(--sage)"}
                    stroke="var(--line)"
                  />
                  <text
                    x={xx(i)}
                    y="23"
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="11"
                  >
                    {a}
                  </text>
                  <line
                    x1={xx(i)}
                    x2={xx(i)}
                    y1="32"
                    y2={58 + hops.length * 25}
                    stroke="var(--sub)"
                    strokeDasharray="3 5"
                  />
                </g>
              ))}
              {hops.map(([a, b, msg], i) => {
                const y = 58 + i * 25,
                  dir = a < b ? 1 : -1;
                return (
                  <g
                    key={i}
                    style={{
                      color: i === pos ? "var(--accent)" : "var(--sub)",
                    }}
                    opacity={i > pos ? 0.25 : 1}
                  >
                    <path
                      d={
                        a === b
                          ? "M" + xx(a) + " " + (y - 9) + "h22v10h-16"
                          : "M" +
                            (xx(a) + 4 * dir) +
                            " " +
                            y +
                            "H" +
                            (xx(b) - 6 * dir)
                      }
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={i === pos ? 2.2 : 1.15}
                      markerEnd={
                        "url(#" +
                        markerId +
                        "-" +
                        (i === pos ? "active" : "idle") +
                        ")"
                      }
                    />
                    <text
                      x={a === b ? xx(a) + 28 : (xx(a) + xx(b)) / 2}
                      y={a === b ? y - 2 : y - 4}
                      textAnchor={a === b ? "start" : "middle"}
                      fontSize="10"
                      fontWeight={i === pos ? 650 : 450}
                      fill="currentColor"
                    >
                      {msg}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="transport">
            <button
              className="primary"
              onClick={() => {
                if (pos === hops.length - 1) S(0);
                P(!play);
              }}
            >
              {play ? "Pause" : "Play trace"}
            </button>
            <button
              disabled={!pos}
              onClick={() => {
                P(false);
                S(pos - 1);
              }}
            >
              Back
            </button>
            <button
              disabled={pos === hops.length - 1}
              onClick={() => {
                P(false);
                S(pos + 1);
              }}
            >
              Step
            </button>
            <button
              onClick={() => {
                P(false);
                S(0);
              }}
            >
              Restart
            </button>
            <span className="counter">
              {pos + 1} / {hops.length}
            </span>
          </div>
          <div className="event" aria-live={play ? "off" : "polite"}>
            <b>
              {m.actors[step[0]]} → {m.actors[step[1]]}
            </b>
            <p>{step[3]}</p>
          </div>
        </div>
        {unit.slug === "btree-pages" && <TreePages step={pos} split={alt} />}
        {unit.slug === "lsm-compaction" && (
          <RunView step={pos} deletion={alt} />
        )}
        {unit.slug === "replication-log" && (
          <div className="metrics">
            {(alt
              ? [
                  [40, 41, 41, 41, 41, 41, 41],
                  [40, 40, 40, 41, 41, 41, 41],
                  [40, 40, 40, 40, 40, 40, 41],
                ]
              : [
                  [40, 41, 41, 41, 41, 41, 41],
                  [40, 40, 40, 41, 41, 41, 41],
                  [40, 40, 40, 40, 41, 41, 41],
                ]
            ).map((row, i) => (
              <b key={i}>
                {row[pos]}
                <small>
                  {
                    [
                      "Primary durable LSN",
                      "Replica received LSN",
                      "Replica applied LSN",
                    ][i]
                  }
                </small>
              </b>
            ))}
          </div>
        )}
        <Disclosure label="Read the complete sequence">
          <Mermaid source={sequence} />
          <ol>
            {hops.map((h, i) => (
              <li key={i}>{h[3]}</li>
            ))}
          </ol>
        </Disclosure>
      </section>
    </>
  );
}
export function ExperimentLab({ unit }: { unit: Unit }) {
  const e = unit.experiment,
    [x, X] = useState(e.initial);
  return (
    <>
      {unit.slug === "lost-update" && <ReservationLab />}
      {unit.slug === "raft-consensus" && <RaftLab />}
      {unit.slug === "message-redelivery" && <QueueLab />}
      {unit.slug === "case-inference" && <InferenceLab />}
      <div className="lab-frame">
        <h3>{e.metric}</h3>
        <label>
          {e.control} · {x} {e.unit}
          <input
            className="courseRange"
            type="range"
            min={e.min}
            max={e.max}
            value={x}
            onChange={(ev) => X(Number(ev.target.value))}
          />
        </label>
        <output className="labResult">
          {display(e.model(x))} {e.output}
        </output>
        <p>{e.explanation}</p>
        <small>{e.trade}</small>
      </div>
    </>
  );
}
