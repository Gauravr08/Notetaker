"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  type MemoryMapBranchColor,
  type MemoryMapData,
} from "@/lib/memoryMap";
import { Button, cn } from "./ui/primitives";

interface MemoryMapViewProps {
  data: MemoryMapData;
  readOnly?: boolean;
  onChange?: (next: MemoryMapData | null) => void;
}

const BRANCH_STYLES: Record<
  MemoryMapBranchColor,
  { headerBg: string; cardBg: string; dot: string }
> = {
  amber: {
    headerBg: "bg-nb-yellow",
    cardBg: "bg-nb-yellow-soft",
    dot: "bg-nb-yellow",
  },
  blue: {
    headerBg: "bg-nb-blue",
    cardBg: "bg-nb-blue-soft",
    dot: "bg-nb-blue",
  },
  green: {
    headerBg: "bg-nb-green",
    cardBg: "bg-nb-green-soft",
    dot: "bg-nb-green",
  },
  rose: {
    headerBg: "bg-nb-pink",
    cardBg: "bg-nb-pink-soft",
    dot: "bg-nb-pink",
  },
};

const BRANCH_COLOR_CYCLE: MemoryMapBranchColor[] = [
  "amber",
  "blue",
  "green",
  "rose",
];

export function MemoryMapView({
  data,
  readOnly = false,
  onChange,
}: MemoryMapViewProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [editingTarget, setEditingTarget] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [addingNodeBranchIdx, setAddingNodeBranchIdx] = useState<number | null>(
    null
  );
  const [newNodeText, setNewNodeText] = useState("");

  function commitCenterEdit() {
    const trimmed = draftText.trim();
    setEditingTarget(null);
    if (!trimmed || trimmed === data.center) return;
    onChange?.({ ...data, center: trimmed });
  }

  function commitBranchTitle(branchIdx: number) {
    const trimmed = draftText.trim();
    setEditingTarget(null);
    if (!trimmed) return;
    const branches = data.branches.map((b, idx) =>
      idx === branchIdx ? { ...b, title: trimmed } : b
    );
    onChange?.({ ...data, branches });
  }

  function commitNodeEdit(branchIdx: number, nodeIdx: number) {
    const trimmed = draftText.trim();
    setEditingTarget(null);
    if (!trimmed) return;
    const branches = data.branches.map((b, bIdx) => {
      if (bIdx !== branchIdx) return b;
      const nodes = b.nodes.map((n, nIdx) => (nIdx === nodeIdx ? trimmed : n));
      return { ...b, nodes };
    });
    onChange?.({ ...data, branches });
  }

  function deleteNode(branchIdx: number, nodeIdx: number) {
    const branches = data.branches.map((b, bIdx) => {
      if (bIdx !== branchIdx) return b;
      return { ...b, nodes: b.nodes.filter((_, idx) => idx !== nodeIdx) };
    });
    onChange?.({ ...data, branches });
  }

  function deleteBranch(branchIdx: number) {
    const branches = data.branches.filter((_, idx) => idx !== branchIdx);
    onChange?.({ ...data, branches });
  }

  function addNode(branchIdx: number) {
    const trimmed = newNodeText.trim();
    if (!trimmed) return;
    const branches = data.branches.map((b, bIdx) =>
      bIdx === branchIdx ? { ...b, nodes: [...b.nodes, trimmed] } : b
    );
    setNewNodeText("");
    setAddingNodeBranchIdx(null);
    onChange?.({ ...data, branches });
  }

  function addBranch() {
    const nextColor =
      BRANCH_COLOR_CYCLE[data.branches.length % BRANCH_COLOR_CYCLE.length];
    onChange?.({
      ...data,
      branches: [
        ...data.branches,
        { title: "New Branch", color: nextColor, nodes: ["Key point"] },
      ],
    });
  }

  return (
    <section
      aria-label="Visual memory map"
      className="mb-6 border-[3px] border-ink bg-paper shadow-nb-sm"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-[3px] border-ink bg-nb-lilac-soft px-3.5 py-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-2 text-left font-bold uppercase tracking-wide text-[12px]"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
          ) : (
            <ChevronDown className="h-4 w-4" strokeWidth={2.5} />
          )}
          <GitBranch className="h-4 w-4" strokeWidth={2.5} />
          <span>Memory Map</span>
          <span className="font-mono text-[11px] font-normal text-muted">
            ({data.branches.length} branches)
          </span>
        </button>

        {!readOnly && (
          <div className="no-print flex items-center gap-2">
            <Button size="sm" onClick={addBranch} className="!h-7 !text-[11px]">
              <Plus className="h-3 w-3" strokeWidth={2.5} />
              Branch
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => onChange?.(null)}
              className="!h-7 !text-[11px]"
            >
              <Trash2 className="h-3 w-3" strokeWidth={2.5} />
              Clear map
            </Button>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="p-4 lg:p-5">
          {/* Center Topic Node + Vertical Spine Connector */}
          <div className="flex flex-col items-center">
            <div className="border-[3px] border-ink bg-nb-yellow px-4 py-2 text-center shadow-nb-sm">
              {editingTarget === "center" && !readOnly ? (
                <input
                  type="text"
                  value={draftText}
                  autoFocus
                  onChange={(e) => setDraftText(e.target.value)}
                  onBlur={commitCenterEdit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitCenterEdit();
                    if (e.key === "Escape") setEditingTarget(null);
                  }}
                  className="bg-surface px-2 py-0.5 text-center text-[15px] font-bold uppercase focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => {
                    if (readOnly) return;
                    setEditingTarget("center");
                    setDraftText(data.center);
                  }}
                  title={readOnly ? undefined : "Click to edit center topic"}
                  className={cn(
                    "text-[15px] font-bold uppercase tracking-tight",
                    !readOnly && "cursor-text hover:underline"
                  )}
                >
                  {data.center}
                </button>
              )}
            </div>

            {data.branches.length > 0 && (
              <div className="h-5 w-[3px] bg-ink" aria-hidden />
            )}
          </div>

          {/* Branches Grid with Top Horizontal Connector Bar */}
          {data.branches.length > 0 && (
            <div className="relative border-t-[3px] border-ink pt-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {data.branches.map((branch, bIdx) => {
                  const style = BRANCH_STYLES[branch.color] ?? BRANCH_STYLES.amber;
                  const branchKey = `branch-${bIdx}`;

                  return (
                    <div
                      key={`${branch.title}-${bIdx}`}
                      className={cn(
                        "flex flex-col border-2 border-ink shadow-nb-xs",
                        style.cardBg
                      )}
                    >
                      <div
                        className={cn(
                          "flex items-center justify-between gap-2 border-b-2 border-ink px-3 py-1.5",
                          style.headerBg
                        )}
                      >
                        {editingTarget === branchKey && !readOnly ? (
                          <input
                            type="text"
                            value={draftText}
                            autoFocus
                            onChange={(e) => setDraftText(e.target.value)}
                            onBlur={() => commitBranchTitle(bIdx)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") commitBranchTitle(bIdx);
                              if (e.key === "Escape") setEditingTarget(null);
                            }}
                            className="min-w-0 flex-1 border border-ink bg-surface px-1.5 py-0.5 text-[12px] font-bold uppercase focus:outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={readOnly}
                            onClick={() => {
                              if (readOnly) return;
                              setEditingTarget(branchKey);
                              setDraftText(branch.title);
                            }}
                            className={cn(
                              "min-w-0 flex-1 truncate text-left text-[12px] font-bold uppercase tracking-wide",
                              !readOnly && "cursor-text hover:underline"
                            )}
                          >
                            {branch.title}
                          </button>
                        )}

                        {!readOnly && (
                          <div className="no-print flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setAddingNodeBranchIdx(bIdx);
                                setNewNodeText("");
                              }}
                              title="Add node"
                              aria-label={`Add node to ${branch.title}`}
                              className="border border-ink bg-surface p-0.5 hover:bg-nb-yellow"
                            >
                              <Plus className="h-3 w-3" strokeWidth={2.5} />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteBranch(bIdx)}
                              title="Delete branch"
                              aria-label={`Delete ${branch.title} branch`}
                              className="border border-ink bg-surface p-0.5 hover:bg-nb-pink"
                            >
                              <X className="h-3 w-3" strokeWidth={2.5} />
                            </button>
                          </div>
                        )}
                      </div>

                      <ul className="space-y-1.5 p-3">
                        {branch.nodes.map((node, nIdx) => {
                          const nodeKey = `node-${bIdx}-${nIdx}`;
                          return (
                            <li
                              key={`${nodeKey}-${node}`}
                              className="group flex items-start gap-2 border-2 border-ink bg-surface px-2.5 py-1.5 text-[13px] leading-snug"
                            >
                              <span
                                aria-hidden
                                className={cn(
                                  "mt-1.5 h-2 w-2 shrink-0 border border-ink",
                                  style.dot
                                )}
                              />
                              {editingTarget === nodeKey && !readOnly ? (
                                <input
                                  type="text"
                                  value={draftText}
                                  autoFocus
                                  onChange={(e) => setDraftText(e.target.value)}
                                  onBlur={() => commitNodeEdit(bIdx, nIdx)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      commitNodeEdit(bIdx, nIdx);
                                    }
                                    if (e.key === "Escape") {
                                      setEditingTarget(null);
                                    }
                                  }}
                                  className="min-w-0 flex-1 bg-paper px-1 text-[13px] focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => {
                                    if (readOnly) return;
                                    setEditingTarget(nodeKey);
                                    setDraftText(node);
                                  }}
                                  className={cn(
                                    "min-w-0 flex-1 text-left",
                                    !readOnly && "cursor-text hover:underline"
                                  )}
                                >
                                  {node}
                                </button>
                              )}

                              {!readOnly && (
                                <button
                                  type="button"
                                  onClick={() => deleteNode(bIdx, nIdx)}
                                  aria-label="Delete node"
                                  className="no-print shrink-0 text-muted opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
                                >
                                  <X className="h-3.5 w-3.5" strokeWidth={2.5} />
                                </button>
                              )}
                            </li>
                          );
                        })}

                        {addingNodeBranchIdx === bIdx && !readOnly && (
                          <li className="no-print flex items-center gap-1.5">
                            <input
                              type="text"
                              value={newNodeText}
                              autoFocus
                              onChange={(e) => setNewNodeText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addNode(bIdx);
                                }
                                if (e.key === "Escape") {
                                  setAddingNodeBranchIdx(null);
                                }
                              }}
                              placeholder="New point..."
                              className="nb-input !py-1 !text-[12px]"
                            />
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => addNode(bIdx)}
                              className="!h-7"
                            >
                              Add
                            </Button>
                          </li>
                        )}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
