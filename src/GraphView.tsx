import React, { useRef, useState } from "react";
import { roles, type Graph, type Role, type Part, type Event } from "./model";
import { Icon } from "./Icons";
export function Glyph({ role }: { role: Role }) {
  const fill = "var(--glyph-fill)",
    side = "var(--glyph-side)",
    top = "var(--glyph-top)",
    ink = "var(--glyph-ink)";
  return (
    <g stroke={ink} strokeWidth="1.7" strokeLinejoin="round" fill={fill}>
      {role === "client" ? (
        <>
          <path d="m-25-18 39-5 9 7v29l-40 5-8-6z" fill={side} />
          <path d="m-25-18 40-4v30l-40 5z" fill={top} />
          <path d="m-21-14 31-3V4l-31 4z" fill="var(--glyph-screen)" />
          <path d="m-8 13 9-1 1 8 10 3-28 3 9-5z" />
          <path d="m-16-7 5 3-5 4m8-1 7-1" fill="none" />
        </>
      ) : role === "dns" || role === "cdn" ? (
        <>
          <circle r="22" fill={top} />
          <ellipse rx="10" ry="22" />
          <path d="M-20-8q20 6 40 0m-40 16q20-5 40 0M0-22v44" fill="none" />
        </>
      ) : ["db", "shard", "replica", "cache", "store"].includes(role) ? (
        <>
          <path d="M-22-14c0-11 44-11 44 0v30c0 12-44 12-44 0z" fill={side} />
          <ellipse cy="-14" rx="22" ry="8" fill={top} />
          <path d="M-22-4c0 11 44 11 44 0m-44 10c0 11 44 11 44 0" fill="none" />
        </>
      ) : role === "lb" || role === "gateway" ? (
        <>
          <path d="m-24-4 24-13L24-4v11L0 20-24 7z" fill={side} />
          <path d="M-24-4 0-17 24-4 0 9z" fill={top} />
          <path d="m-10-2 6-3 4 2 8-5m-8 5 8 1" fill="none" />
        </>
      ) : (
        <>
          {[-10, 1, 12].map((y) => (
            <g key={y} transform={"translate(0 " + y + ")"}>
              <path d="m-24-5 16-9 32 5v8L8 9-24 4z" fill={side} />
              <path d="m-24-5 16-9 32 5L8 0z" fill={top} />
              <path d="m-24-5 32 5v9l-32-5z" />
              <path d="m-18 0 9 1.5m11 1.6 2 .3" />
            </g>
          ))}
        </>
      )}
    </g>
  );
}
export type GraphProps = {
  g: Graph;
  step?: Event;
  selected?: string;
  onSelect?: (id: string) => void;
  onMove?: (id: string, x: number, y: number) => void;
  id?: string;
};
export function Picture({
  g,
  step,
  selected,
  onSelect,
  onMove,
  id = "network",
}: GraphProps) {
  const [zoom, Z] = useState(1),
    [pan, P] = useState([0, 0]);
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<{
      id: string;
      x: number;
      y: number;
      px: number;
      py: number;
      moved: boolean;
    } | null>(null);
  const width = Math.max(630, ...g.nodes.map((p) => p.x + 82)),
    height = Math.max(228, ...g.nodes.map((p) => p.y + 58));
  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const mat = svg.current?.getScreenCTM();
    if (!mat) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(mat.inverse());
    return [p.x, p.y];
  };
  const line = (a: Part, b: Part) => {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy) || 1;
    const reach = (p: Part) =>
      Math.min(
        66 / Math.max(0.001, Math.abs(dx / len)),
        48 / Math.max(0.001, Math.abs(dy / len)),
      );
    return [
      a.x + (dx / len) * reach(a),
      a.y + (dy / len) * reach(a),
      b.x - (dx / len) * (reach(b) + 4),
      b.y - (dy / len) * (reach(b) + 4),
    ];
  };
  return (
    <div className="drawing">
      <svg
        id={id}
        role="group"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const delta: Record<string, number[]> = {
            ArrowLeft: [20, 0],
            ArrowRight: [-20, 0],
            ArrowUp: [0, 20],
            ArrowDown: [0, -20],
          };
          if (delta[e.key]) {
            e.preventDefault();
            P([pan[0] + delta[e.key][0], pan[1] + delta[e.key][1]]);
          }
        }}
        aria-label="Interactive architecture diagram. Use arrow keys to pan."
        ref={svg}
        viewBox={"0 0 " + width + " " + height}
        onPointerDown={(e) => {
          const [x, y] = point(e);
          const target =
            (e.target as Element)
              .closest("[data-part]")
              ?.getAttribute("data-part") || "";
          drag.current = {
            id: target,
            x,
            y,
            px: pan[0],
            py: pan[1],
            moved: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const [x, y] = point(e);
          if (Math.abs(x - d.x) + Math.abs(y - d.y) > 3) d.moved = true;
          if (d.id && onMove && d.moved)
            onMove(
              d.id,
              Math.max(65, Math.min(1200, (x - pan[0]) / zoom)),
              Math.max(50, Math.min(600, (y - pan[1]) / zoom)),
            );
          else if (!d.id) P([d.px + x - d.x, d.py + y - d.y]);
        }}
        onPointerUp={() => {
          const d = drag.current;
          if (d?.id && !d.moved) onSelect?.(d.id);
          drag.current = null;
        }}
        onPointerCancel={() => (drag.current = null)}
      >
        <defs>
          {["base", "active"].map((k) => (
            <marker
              key={k}
              id={id + k}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path
                d="M0 0 10 5 0 10z"
                fill={k === "active" ? "var(--accent)" : "var(--canvas-edge)"}
              />
            </marker>
          ))}
        </defs>
        <g transform={"translate(" + pan.join(" ") + ") scale(" + zoom + ")"}>
          {g.edges.map((edge, i) => {
            const a = g.nodes.find((n) => n.id === edge.from),
              b = g.nodes.find((n) => n.id === edge.to);
            if (!a || !b) return null;
            const forward = step?.from === a.id && step.to === b.id,
              reverse = step?.from === b.id && step.to === a.id;
            const active = forward || reverse;
            const [x, y, u, v] = reverse ? line(b, a) : line(a, b);
            return (
              <line
                key={"line-" + i}
                x1={x}
                y1={y}
                x2={u}
                y2={v}
                stroke={active ? "var(--accent)" : "var(--canvas-edge)"}
                strokeWidth={active ? 2.8 : 1.7}
                strokeDasharray={active ? "6 3" : "4 4"}
                markerEnd={"url(#" + id + (active ? "active" : "base") + ")"}
              />
            );
          })}
          {g.nodes.map((n) => (
            <g
              key={n.id}
              role="button"
              tabIndex={0}
              aria-label={"Inspect " + n.label}
              data-part={n.id}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect?.(n.id);
                }
              }}
              transform={"translate(" + n.x + " " + n.y + ")"}
              opacity={n.up ? 1 : 0.55}
              style={{ cursor: onMove ? "move" : "pointer" }}
            >
              <rect
                x="-62"
                y="-45"
                width="124"
                height="88"
                rx="9"
                stroke={
                  n.id === step?.to
                    ? "var(--accent)"
                    : selected === n.id
                      ? "#488269"
                      : "var(--node-border)"
                }
                strokeWidth={n.id === step?.to || selected === n.id ? 2.4 : 1.2}
                fill={n.id === step?.to ? "var(--node-active-bg)" : "var(--node-bg)"}
              />
              <g transform="translate(0 -9) scale(.83)">
                <Glyph role={n.role} />
              </g>
              <text
                textAnchor="middle"
                y="29"
                fontFamily="sans-serif"
                fontWeight="600"
                fontSize="13"
                fill="var(--ink)"
              >
                {n.label.slice(0, 19)}
              </text>
              <circle
                cx="49"
                cy="-32"
                r="3.3"
                fill={n.up ? "#51926e" : "#bc4838"}
              />
            </g>
          ))}
          {g.edges.map((edge, i) => {
            const a = g.nodes.find((n) => n.id === edge.from),
              b = g.nodes.find((n) => n.id === edge.to);
            if (!a || !b) return null;
            const forward = step?.from === a.id && step.to === b.id,
              reverse = step?.from === b.id && step.to === a.id;
            const active = forward || reverse;
            const [x, y, u, v] = reverse ? line(b, a) : line(a, b);
            const mx = (x + u) / 2,
              my = (y + v) / 2 - 7;
            const pillW = Math.max(28, edge.protocol.length * 6.8 + 10);
            return (
              <g key={"lbl-" + i} style={{ pointerEvents: "none" }}>
                <rect
                  x={mx - pillW / 2}
                  y={my - 9}
                  width={pillW}
                  height={13}
                  rx="4"
                  fill="var(--canvas-pill)"
                  stroke={active ? "var(--accent)" : "var(--node-border)"}
                  strokeWidth="0.75"
                />
                <text
                  x={mx}
                  y={my + 0.5}
                  fontSize="9.5"
                  fontWeight={active ? "700" : "600"}
                  textAnchor="middle"
                  fill={active ? "var(--accent)" : "var(--canvas-label)"}
                  fontFamily="ui-monospace, monospace"
                >
                  {edge.protocol}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      <div className="zoom">
        <button
          aria-label="Zoom out"
          onClick={() => Z(Math.max(0.5, zoom - 0.25))}
        >
          −
        </button>
        <button
          aria-label="Reset viewport"
          onClick={() => {
            Z(1);
            P([0, 0]);
          }}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          aria-label="Zoom in"
          onClick={() => Z(Math.min(2.5, zoom + 0.25))}
        >
          +
        </button>
      </div>
    </div>
  );
}
export function Inspector({ n, toggle }: { n?: Part; toggle?: () => void }) {
  return n ? (
    <div className="inspect">
      <Icon name="stack" />
      <div>
        <strong>{n.label}</strong>
        <small>{roles[n.role][1]}</small>
      </div>
      {toggle && (
        <button onClick={toggle}>{n.up ? "Disable" : "Restore"}</button>
      )}
    </div>
  ) : null;
}
