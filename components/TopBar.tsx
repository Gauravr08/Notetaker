"use client";

import {
  ChevronDown,
  Home,
  Layers,
  Loader2,
  Settings,
  X,
  Zap,
} from "lucide-react";
import { Library } from "./Library";
import type { Binder } from "@/db/schema";
import { Button, cn } from "./ui/primitives";
import { Menu, MenuItem, MenuLabel, MenuSeparator } from "./ui/overlays";

export type WorkspaceMode = "shelf" | "binder" | "revision";

interface TopBarProps {
  currentPage: number | null;
  mode: WorkspaceMode;
  binders: Binder[];
  activeBinder: Binder | null;
  activeView: "index" | "page";
  revisionDueCount: number;
  isPending: boolean;
  onGoHome: () => void;
  onSelectBinder: (binderId: number) => void;
  onSelectView: (view: "index" | "page") => void;
  onOpenRevisionDesk: () => void;
  onExitRevisionDesk: () => void;
  onOpenAISettings: () => void;
  /** Quick capture (also Alt+N). */
  onQuickCapture: () => void;
}

export function TopBar({
  currentPage,
  mode,
  binders,
  activeBinder,
  activeView,
  revisionDueCount,
  isPending,
  onGoHome,
  onSelectBinder,
  onSelectView,
  onOpenRevisionDesk,
  onExitRevisionDesk,
  onOpenAISettings,
  onQuickCapture,
}: TopBarProps) {
  return (
    <header className="no-print relative z-30 flex h-16 shrink-0 items-center gap-3 border-b-[3px] border-ink bg-surface px-4">
      {/* Brand */}
      <button
        type="button"
        onClick={onGoHome}
        className="group flex items-center gap-2 pr-1"
        aria-label="Folio — go to shelf"
      >
        <span className="flex h-9 w-9 items-center justify-center border-[3px] border-ink bg-nb-yellow text-lg font-bold leading-none shadow-nb-xs transition-transform group-hover:-rotate-6">
          F
        </span>
        <span className="hidden text-xl font-bold uppercase tracking-tight sm:inline">
          Folio
        </span>
      </button>

      <span aria-hidden className="text-2xl font-bold text-faint">
        /
      </span>

      {mode === "shelf" && (
        <span className="text-[15px] font-bold uppercase">Shelf</span>
      )}

      {mode === "revision" && (
        <span className="inline-flex items-center gap-2 text-[15px] font-bold uppercase">
          <Layers className="h-4 w-4" strokeWidth={2.5} />
          <span className="hidden sm:inline">Revision desk</span>
          <span className="sm:hidden">Review</span>
        </span>
      )}

      {mode === "binder" && activeBinder && (
        <>
          {/* Binder switcher */}
          <Menu
            width="w-72"
            renderTrigger={(p) => (
              <button
                type="button"
                {...p}
                className="flex h-9 max-w-[18rem] items-center gap-2 border-2 border-ink bg-surface pl-1.5 pr-2 text-[14px] font-bold shadow-nb-xs hover:bg-nb-yellow-soft"
              >
                <span
                  aria-hidden
                  className="h-5 w-5 shrink-0 border-2 border-ink"
                  style={{ backgroundColor: activeBinder.color }}
                />
                <span className="truncate uppercase">{activeBinder.title}</span>
                <ChevronDown className="h-4 w-4 shrink-0" strokeWidth={2.5} />
              </button>
            )}
          >
            <MenuLabel>Switch binder</MenuLabel>
            {binders.map((b) => (
              <MenuItem
                key={b.id}
                checked={b.id === activeBinder.id}
                onSelect={() => onSelectBinder(b.id)}
                icon={
                  <span
                    className="h-4 w-4 border-2 border-ink"
                    style={{ backgroundColor: b.color }}
                  />
                }
              >
                {b.title}
              </MenuItem>
            ))}
            <MenuSeparator />
            <MenuItem icon={<Home className="h-4 w-4" />} onSelect={onGoHome}>
              All binders
            </MenuItem>
          </Menu>

          {/* View tabs */}
          <nav
            aria-label="Binder views"
            className="ml-2 hidden h-9 border-2 border-ink md:flex"
          >
            {(
              [
                { id: "page", label: "Pages" },
                { id: "index", label: "Contents" },
              ] as const
            ).map((tab, i) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => onSelectView(tab.id)}
                  className={cn(
                    "px-3.5 text-[13px] font-bold uppercase tracking-wide",
                    i > 0 && "border-l-2 border-ink",
                    active ? "bg-ink text-white" : "hover:bg-nb-yellow-soft",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </>
      )}

      <div className="ml-auto flex items-center gap-3">
        <Library page={currentPage} />
        {isPending && (
          <Loader2
            className="h-5 w-5 animate-spin"
            strokeWidth={2.5}
            aria-label="Loading"
          />
        )}

        <Button
          size="sm"
          onClick={onQuickCapture}
          title="Quick capture (Alt+N)"
          aria-label="Quick capture"
          aria-keyshortcuts="Alt+N"
        >
          <Zap className="h-4 w-4" strokeWidth={2.5} />
          <span className="hidden sm:inline">Capture</span>
        </Button>

        <Button
          size="sm"
          onClick={onOpenAISettings}
          title="OpenCode AI Settings"
          aria-label="AI Settings"
        >
          <Settings className="h-4 w-4" strokeWidth={2.5} />
          <span className="hidden sm:inline">AI</span>
        </Button>

        {mode === "revision" ? (
          <Button size="sm" onClick={onExitRevisionDesk}>
            <X className="h-4 w-4" strokeWidth={2.5} />
            Exit desk
          </Button>
        ) : (
          <Button
            size="sm"
            variant={revisionDueCount > 0 ? "primary" : "neutral"}
            aria-label={"Revision desk " + revisionDueCount}
            onClick={onOpenRevisionDesk}
          >
            <Layers className="h-4 w-4" strokeWidth={2.5} />
            <span className="hidden sm:inline">Revision desk</span>
            <span className="ml-0.5 border-2 border-ink bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-none">
              {revisionDueCount}
            </span>
          </Button>
        )}
      </div>
    </header>
  );
}
