import { useMemo } from "react";
import type { TaskView } from "../../api/client.ts";
import { statusTone, type Tone } from "../../components/ui.tsx";
import { displayOf } from "../../lib/task-actions.ts";
import { describeDependencies } from "./DependencyPicker.tsx";

export interface GraphNode {
  id: string;
  title: string;
  /** Its state in the Tasks tab's words. */
  label: string;
  status: string;
  layer: number;
  row: number;
}
export interface GraphEdge {
  from: string;
  to: string;
}

/**
 * Layered layout of the task dependency graph: a task's layer is one more than the deepest
 * task it depends on (edges to unknown tasks are dropped; a cycle is cut at the repeated
 * node). Pure, so the picture is testable without a DOM.
 */
export function layoutGraph(tasks: TaskView[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const layerOf = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    const known = layerOf.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const task = byId.get(id);
    let layer = 0;
    for (const dep of task?.dependsOn ?? []) {
      if (byId.has(dep)) layer = Math.max(layer, depth(dep) + 1);
    }
    visiting.delete(id);
    layerOf.set(id, layer);
    return layer;
  };
  const rowsPerLayer = new Map<number, number>();
  const nodes: GraphNode[] = tasks.map((t) => {
    const layer = depth(t.id);
    const row = rowsPerLayer.get(layer) ?? 0;
    rowsPerLayer.set(layer, row + 1);
    return {
      id: t.id,
      title: t.title,
      status: t.status,
      label: displayOf(t).label,
      layer,
      row,
    };
  });
  const edges: GraphEdge[] = tasks.flatMap((t) =>
    t.dependsOn.filter((dep) => byId.has(dep)).map((dep) => ({ from: dep, to: t.id })),
  );
  return { nodes, edges };
}

const NODE_W = 150;
const NODE_H = 34;
const GAP_X = 50;
const GAP_Y = 12;

function fillClass(tone: Tone): string {
  switch (tone) {
    case "good":
      return "fill-emerald-100 dark:fill-emerald-900/60";
    case "warn":
      return "fill-amber-100 dark:fill-amber-900/60";
    case "bad":
      return "fill-red-100 dark:fill-red-900/60";
    case "info":
      return "fill-blue-100 dark:fill-blue-900/60";
    default:
      return "fill-neutral-100 dark:fill-neutral-800";
  }
}

function DependencyGraph({ tasks }: { tasks: TaskView[] }) {
  const { nodes, edges } = useMemo(() => layoutGraph(tasks), [tasks]);
  if (nodes.length === 0) {
    return <p className="text-sm text-neutral-600 dark:text-neutral-400">No tasks yet.</p>;
  }
  const layers = Math.max(...nodes.map((n) => n.layer)) + 1;
  const rows = Math.max(...nodes.map((n) => n.row)) + 1;
  const width = layers * (NODE_W + GAP_X) - GAP_X + 8;
  const height = rows * (NODE_H + GAP_Y) - GAP_Y + 8;
  const pos = new Map(
    nodes.map((n) => [
      n.id,
      { x: 4 + n.layer * (NODE_W + GAP_X), y: 4 + n.row * (NODE_H + GAP_Y) },
    ]),
  );
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto max-w-none"
      style={{ width }}
      role="img"
      aria-label={`A drawing of ${nodes.length} tasks; what waits for what is in the list below it`}
      data-testid="dependency-graph"
    >
      <defs>
        <marker
          id="dep-arrow"
          viewBox="0 0 8 8"
          refX={8}
          refY={4}
          markerWidth={6}
          markerHeight={6}
          orient="auto"
        >
          <path d="M0,0 L8,4 L0,8 z" className="fill-neutral-500" />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) return null;
        return (
          <line
            key={`${e.from}->${e.to}`}
            x1={a.x + NODE_W}
            y1={a.y + NODE_H / 2}
            x2={b.x}
            y2={b.y + NODE_H / 2}
            className="stroke-neutral-500"
            strokeWidth={1.5}
            markerEnd="url(#dep-arrow)"
            data-testid="graph-edge"
            data-from={e.from}
            data-to={e.to}
          />
        );
      })}
      {nodes.map((n) => {
        const p = pos.get(n.id);
        if (!p) return null;
        const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);
        return (
          <g key={n.id} data-testid="graph-node" data-task-id={n.id} data-status={n.status}>
            <rect
              x={p.x}
              y={p.y}
              width={NODE_W}
              height={NODE_H}
              rx={4}
              className={`${fillClass(statusTone(n.status))} stroke-neutral-300 dark:stroke-neutral-700`}
              strokeWidth={1}
            />
            <text
              x={p.x + 8}
              y={p.y + 15}
              className="fill-neutral-900 text-[11px] dark:fill-neutral-100"
            >
              {cut(n.title, 22)}
            </text>
            <text
              x={p.x + 8}
              y={p.y + 28}
              className="fill-neutral-700 text-[10px] dark:fill-neutral-300"
            >
              {cut(n.label, 26)}
            </text>
            <title>
              {n.title} ({n.label})
            </title>
          </g>
        );
      })}
    </svg>
  );
}

/** What waits for what, left to right; behind a line of its own, below the story. */
export function DependencyGraphSection({ tasks }: { tasks: TaskView[] | null }) {
  const byId = new Map((tasks ?? []).map((t) => [t.id, t]));
  const waits = (tasks ?? []).filter((t) => t.dependsOn.length > 0);
  return (
    <details className="text-sm" data-testid="dependencies">
      <summary className="cursor-pointer py-2 font-medium">What waits for what</summary>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">
        Left to right: a task stands after every task it waits for.
      </p>
      <div className="mt-2 overflow-x-auto">{tasks ? <DependencyGraph tasks={tasks} /> : null}</div>
      {waits.length ? (
        <ul className="mt-2 space-y-1" data-testid="dependency-list">
          {waits.map((t) => (
            <li key={t.id}>
              "{t.title}" {t.status === "done" ? "came after" : "waits for"}{" "}
              {describeDependencies(t, byId)}
            </li>
          ))}
        </ul>
      ) : null}
    </details>
  );
}
