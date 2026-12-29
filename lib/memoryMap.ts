export type MemoryMapBranchColor = "amber" | "blue" | "green" | "rose";

export interface MemoryMapBranch {
  title: string;
  color: MemoryMapBranchColor;
  nodes: string[];
}

export interface MemoryMapData {
  center: string;
  branches: MemoryMapBranch[];
}

const VALID_COLORS = new Set<MemoryMapBranchColor>([
  "amber",
  "blue",
  "green",
  "rose",
]);

export function parseMemoryMap(raw: string | null | undefined): MemoryMapData | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return normalizeMemoryMap(parsed);
  } catch {
    return null;
  }
}

export function normalizeMemoryMap(input: unknown): MemoryMapData | null {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  const center =
    typeof obj.center === "string" ? obj.center.trim() : "";
  const rawBranches = Array.isArray(obj.branches) ? obj.branches : [];

  const branches: MemoryMapBranch[] = rawBranches
    .map((b): MemoryMapBranch | null => {
      if (!b || typeof b !== "object") return null;
      const bo = b as Record<string, unknown>;
      const title = typeof bo.title === "string" ? bo.title.trim() : "";
      if (!title) return null;
      const rawColor =
        typeof bo.color === "string" ? bo.color.toLowerCase() : "amber";
      const color: MemoryMapBranchColor = VALID_COLORS.has(
        rawColor as MemoryMapBranchColor
      )
        ? (rawColor as MemoryMapBranchColor)
        : "amber";
      const nodes = Array.isArray(bo.nodes)
        ? bo.nodes
            .filter((n): n is string => typeof n === "string")
            .map((n) => n.trim())
            .filter(Boolean)
        : [];
      return { title, color, nodes };
    })
    .filter((b): b is MemoryMapBranch => b !== null);

  if (!center && branches.length === 0) return null;
  return {
    center: center || "Topic Overview",
    branches,
  };
}

export function serializeMemoryMap(data: MemoryMapData | null): string {
  if (!data) return "";
  if (!data.center.trim() && data.branches.length === 0) return "";
  return JSON.stringify(data);
}

export function memoryMapToMarkdown(raw: string | null | undefined): string {
  const map = parseMemoryMap(raw);
  if (!map) return "";

  const lines: string[] = [`- **${map.center}**`];
  for (const branch of map.branches) {
    lines.push(`  - **${branch.title}**`);
    for (const node of branch.nodes) {
      lines.push(`    - ${node}`);
    }
  }
  return lines.join("\n");
}
