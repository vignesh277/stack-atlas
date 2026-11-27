import React from "react";
export function TreePages({ step, split }: { step: number; split: boolean }) {
  const moved = split && step >= 2,
    linked = split && step >= 3;
  function page(x: number, y: number, text: string, active: boolean) {
    return (
      <g>
        <rect
          x={x - 63}
          y={y - 17}
          width="126"
          height="34"
          rx="5"
          stroke={active ? "var(--accent)" : "var(--line)"}
          fill={active ? "var(--tint)" : "var(--sage)"}
        />
        <text
          x={x}
          y={y + 5}
          fill="var(--ink)"
          textAnchor="middle"
          fontFamily="monospace"
          fontSize="13"
        >
          {text}
        </text>
      </g>
    );
  }
  return (
    <figure className="storageView">
      <figcaption>
        B+ tree page contents ·{" "}
        {linked
          ? "new separator installed"
          : moved
            ? "right leaf allocated"
            : "initial pages"}
      </figcaption>
      <svg
        role="img"
        aria-label={
          linked
            ? "Root separators 50 and 76 route to three leaves"
            : "Root separator 50 routes to two leaves"
        }
        viewBox="0 0 520 135"
      >
        <g stroke="var(--sub)" fill="none">
          <path d="M260 44 95 92M260 44 260 92" />
          {linked && <path d="M260 44 425 92" />}
          {moved && <path strokeDasharray="3 4" d="M323 104H362" />}
        </g>
        {page(260, 29, linked ? "50 | 76" : "50", step === 0 || linked)}
        {page(95, 104, "12 | 33", false)}
        {page(
          260,
          104,
          moved ? "62 | 73" : "62 | 73 | 81",
          step > 0 && !linked,
        )}
        {moved && page(425, 104, "76 | 81", true)}
      </svg>
    </figure>
  );
}
export function RunView({
  step,
  deletion,
}: {
  step: number;
  deletion: boolean;
}) {
  const val = deletion ? "P → deleted @9" : "P → 20 @8";
  const rows = [
    ["Memtable", step === 1 ? val : "—"],
    ["New immutable run", step >= 2 ? val : "—"],
    [
      "Older run",
      !deletion && step >= 3 ? "Merged; older P discarded" : "P → 10 @3",
    ],
  ];
  return (
    <figure className="storageView">
      <figcaption>Versions of product P · newest first</figcaption>
      <div className="raftNodes">
        {rows.map(([name, value]) => (
          <div key={name}>
            <b>{name}</b>
            <code>{value}</code>
          </div>
        ))}
      </div>
      <small>
        {deletion && step >= 2
          ? "The newest tombstone masks the older value."
          : "@ denotes the sequence number of a version."}
      </small>
    </figure>
  );
}
