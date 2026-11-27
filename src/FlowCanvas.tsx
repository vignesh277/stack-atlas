// Loaded by Vite when the optional React Flow package is available.
import React from "react";
import { ReactFlow, Background, Controls, MarkerType } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { type GraphProps } from "./GraphView";
import { useThemeMode } from "./storage";
export function FlowCanvas({
  g,
  selected,
  onSelect,
  onMove,
  onConnect,
}: { onConnect?: (a: string, b: string) => void } & GraphProps) {
  const mode = useThemeMode();
  const dark = mode === "dark";
  return (
    <div className="flow-canvas" style={{ height: 380 }}>
      <ReactFlow
        fitView
        fitViewOptions={{ padding: 0.2 }}
        colorMode={mode}
        nodes={g.nodes.map((n) => ({
          id: n.id,
          position: { x: n.x, y: n.y },
          selected: n.id === selected,
          data: { label: n.label + (n.up ? "" : " · offline") },
          style: {
            width: 126,
            padding: "8px 10px",
            fontSize: 12,
            fontWeight: 600,
            borderRadius: 9,
            background: dark ? "#23362c" : "#fffefa",
            color: dark ? "#e2ebdf" : "#23382e",
            borderColor: n.up ? (dark ? "#5aa27f" : "#498365") : "#b64d34",
          },
        }))}
        edges={g.edges.map((e) => ({
          id: e.from + ">" + e.to,
          source: e.from,
          target: e.to,
          label: e.protocol,
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 4,
          labelBgStyle: { fill: dark ? "#1c2a22" : "#faf9f5", fillOpacity: 0.94 },
          labelStyle: {
            fill: dark ? "#b3c3b5" : "#465c50",
            fontSize: 10,
            fontFamily: "ui-monospace, monospace",
          },
          markerEnd: { type: MarkerType.ArrowClosed },
        }))}
        onNodeClick={(_, n) => onSelect?.(n.id)}
        onNodeDrag={(_, n) => onMove?.(n.id, n.position.x, n.position.y)}
        onNodesChange={(changes) =>
          changes.forEach((c) => {
            if (c.type === "position" && c.position)
              onMove?.(c.id, c.position.x, c.position.y);
          })
        }
        onConnect={(c) => onConnect?.(c.source, c.target)}
      >
        <Background />
        <Controls />
      </ReactFlow>
    </div>
  );
}
