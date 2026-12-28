import type { DataAssetRow, StateStore } from "@forerunner/state";
import { formatBytes, StoredAssetInfo } from "../data/types.ts";

/** The tools a task's run is given while its project has registered data (read-only, capped). */
export const REGISTERED_DATA_TOOLS = ["data_sample", "data_describe"] as const;

const MAX_ASSETS = 12;
const MAX_SAMPLE_CHARS = 1_200;
const MAX_CHARS = 6_000;

function lineOf(row: DataAssetRow): string {
  const parsed = StoredAssetInfo.safeParse(row.sample);
  const info = parsed.success ? parsed.data : null;
  const m = info?.metadata;
  const facts = [
    row.kind,
    ...(row.size_bytes > 0 ? [formatBytes(row.size_bytes)] : []),
    ...(m?.rowCount != null ? [`${m.rowCountExact ? "" : "about "}${m.rowCount} rows`] : []),
    ...(m?.columns?.length
      ? [
          `columns ${m.columns
            .slice(0, 40)
            .map((c) => `${c.name} (${c.type})`)
            .join(", ")}`,
        ]
      : []),
  ];
  const s = info?.sample;
  const first =
    s?.kind === "rows"
      ? (s.rows ?? []).map((r) => JSON.stringify(r)).join(" ")
      : s?.kind === "text"
        ? (s.text ?? "")
        : s?.kind === "entries"
          ? (s.entries ?? []).join(", ")
          : "";
  const cut = first.length > MAX_SAMPLE_CHARS;
  const shown = first
    ? ` ${s?.truncated || cut ? "Its start" : "All of it"}, as data: ${JSON.stringify(first.slice(0, MAX_SAMPLE_CHARS))}`
    : "";
  return `- ${JSON.stringify(info?.name ?? row.locator)} (id ${row.id}; ${facts.join(", ")}).${shown}`;
}

/**
 * U-134: the data registered for a task's project (the Data tab: "Agents see the metadata and a
 * sample"), newest first, one line each, for the brief and the review. Before, no brief named it
 * and no run had a tool for it: a designer asked to show the registered visits drew made-up
 * numbers and said the data does not exist.
 */
export async function registeredDataLines(
  store: Pick<StateStore, "dataAsset">,
  projectId: string | null | undefined,
): Promise<string[]> {
  if (!projectId) return [];
  const rows = await store.dataAsset.forProject(projectId).catch(() => []);
  const out: string[] = [];
  let left = MAX_CHARS;
  for (const row of [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const line = lineOf(row);
    left -= line.length;
    if (out.length >= MAX_ASSETS || left < 0) break;
    out.push(line);
  }
  const more = rows.length - out.length;
  if (more > 0)
    out.push(`- and ${more} more (not listed here; ask the person for the one you need)`);
  return out;
}
