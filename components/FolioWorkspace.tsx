"use client";

import { AlertCircle, CheckCircle2, ChevronLeft, X } from "lucide-react";

import dynamic from "next/dynamic";

const AISettingsModal = dynamic(
  () => import("./AISettingsModal").then((m) => m.AISettingsModal),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
const BinderIndex = dynamic(
  () => import("./BinderIndex").then((m) => m.BinderIndex),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
const FrontIndexSheet = dynamic(
  () => import("./FrontIndexSheet").then((m) => m.FrontIndexSheet),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
const PageCanvas = dynamic(
  () => import("./PageCanvas").then((m) => m.PageCanvas),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
import { QuickCaptureModal } from "./QuickCaptureModal";
const SourceNotesModal = dynamic(
  () => import("./SourceNotesModal").then((m) => m.SourceNotesModal),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
const RevisionDesk = dynamic(
  () => import("./RevisionDesk").then((m) => m.RevisionDesk),
  {
    loading: () => (
      <span role="status" className="m-auto p-4">
        Loading…
      </span>
    ),
  },
);
import { ShelfHome } from "./ShelfHome";
import { TopBar } from "./TopBar";

import {
  useWorkspace,
  type FolioWorkspaceProps,
} from "@/features/workspace/useWorkspace";
export type { InitialWorkspaceView } from "@/features/workspace/useWorkspace";
export function FolioWorkspace({
  initialData,
  initialView,
}: FolioWorkspaceProps) {
  const {
    isPending,
    binders,
    sections,
    pages,
    setPages,
    stickyNotes,
    allSections,
    allPages,
    allStickyNotes,
    activeBinderId,
    activePageId,
    sidebarOpen,
    toggleSidebar,
    activeView,
    aiSettingsOpen,
    setAiSettingsOpen,
    errorMessage,
    setErrorMessage,
    quickCaptureOpen,
    setQuickCaptureOpen,
    sourceModalOpen,
    setSourceModalOpen,
    notice,
    setNotice,
    clock,
    revisionDueCount,
    handleOpenRevisionDesk,
    handleGoHome,
    handleSelectPagesView,
    handleExitRevisionDesk,
    handleSelectBinder,
    handleSelectFrontIndex,
    handleSelectPage,
    handleOpenInBinderFromRevision,
    handleCreateBinder,
    handleRenameBinder,
    handleChangeBinderColor,
    handleUpdateBinderDetails,
    handleDeleteBinder,
    handleCreateSection,
    handleRenameSection,
    handleChangeSectionColor,
    handleDeleteSection,
    handleCommitSectionsReorder,
    handleCommitPagesReorder,
    handleMovePageToSection,
    handleNudgePage,
    handleCreatePage,
    handleQuickCapture,
    handleSourcePageCreated,
    handleImportNotes,
    handleUpdatePageFields,
    handleMarkPageRevised,
    handleSnoozePage,
    handleDeletePage,
    handleCreateStickyNote,
    handleUpdateStickyNote,
    handleDeleteStickyNote,
    handleStickyNotesAdded,
    activeBinder,
    activePageIndex,
    activePage,
    activeSection,
    activePageStickyNotes,
    canMoveUp,
    canMoveDown,
    effectiveMode,
  } = useWorkspace({ initialData, initialView });
  return (
    <div className="print-workspace-root relative flex h-screen w-screen flex-col overflow-hidden bg-paper">
      <TopBar
        currentPage={
          effectiveMode === "binder" && activeView === "page"
            ? activePageId
            : null
        }
        mode={effectiveMode}
        binders={binders}
        activeBinder={activeBinder}
        activeView={activeView}
        revisionDueCount={revisionDueCount}
        isPending={isPending}
        onGoHome={handleGoHome}
        onSelectBinder={handleSelectBinder}
        onSelectView={(view) =>
          view === "index" ? handleSelectFrontIndex() : handleSelectPagesView()
        }
        onOpenRevisionDesk={handleOpenRevisionDesk}
        onExitRevisionDesk={handleExitRevisionDesk}
        onOpenAISettings={() => setAiSettingsOpen(true)}
        onQuickCapture={() => setQuickCaptureOpen(true)}
      />

      {errorMessage && (
        <div
          role="alert"
          className="no-print nb-anim-pop absolute left-1/2 top-20 z-50 flex w-[min(92vw,560px)] -translate-x-1/2 items-center justify-between gap-3 border-[3px] border-ink bg-nb-pink px-4 py-3 text-[14px] font-bold shadow-nb"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-5 w-5 shrink-0" strokeWidth={2.5} />
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="border-2 border-ink bg-surface p-1 hover:bg-nb-yellow"
            aria-label="Dismiss error"
          >
            <X className="h-4 w-4" strokeWidth={2.5} />
          </button>
        </div>
      )}

      {notice && !errorMessage && (
        <div
          role="status"
          className="no-print nb-anim-pop absolute left-1/2 top-20 z-50 flex w-[min(92vw,560px)] -translate-x-1/2 items-center justify-between gap-3 border-[3px] border-ink bg-nb-green px-4 py-3 text-[14px] font-bold shadow-nb"
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <CheckCircle2 className="h-5 w-5 shrink-0" strokeWidth={2.5} />
            <span className="truncate">{notice.text}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {notice.open && (
              <button
                type="button"
                onClick={() => {
                  const target = notice.open!;
                  setNotice(null);
                  handleOpenInBinderFromRevision(
                    target.binderId,
                    target.pageId,
                  );
                }}
                className="border-2 border-ink bg-surface px-2 py-0.5 text-[13px] hover:bg-nb-yellow"
              >
                Open
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="border-2 border-ink bg-surface p-1 hover:bg-nb-yellow"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </span>
        </div>
      )}

      {sourceModalOpen && activeBinder && (
        <SourceNotesModal
          binder={activeBinder}
          sections={sections}
          defaultSectionId={
            pages.find((p) => p.id === activePageId)?.sectionId ??
            sections[0]?.id ??
            null
          }
          onClose={() => setSourceModalOpen(false)}
          onCreated={handleSourcePageCreated}
          onOpenAISettings={() => setAiSettingsOpen(true)}
        />
      )}

      {quickCaptureOpen && (
        <QuickCaptureModal
          binders={binders}
          activeBinderId={effectiveMode === "binder" ? activeBinderId : null}
          onClose={() => setQuickCaptureOpen(false)}
          onCapture={handleQuickCapture}
        />
      )}

      <div className="print-workspace-root flex min-h-0 flex-1 overflow-hidden">
        {effectiveMode === "shelf" ? (
          <ShelfHome
            summaries={initialData.summaries}
            binders={binders}
            allSections={allSections}
            allPages={allPages}
            revisionDueCount={revisionDueCount}
            isPending={isPending}
            onSelectBinder={handleSelectBinder}
            onOpenRevisionDesk={handleOpenRevisionDesk}
            onCreateBinder={handleCreateBinder}
            onRenameBinder={handleRenameBinder}
            onChangeBinderColor={handleChangeBinderColor}
            onDeleteBinder={handleDeleteBinder}
            onImportNotes={(files, ai) => handleImportNotes(files, undefined, ai)}
          />
        ) : effectiveMode === "revision" ? (
          <RevisionDesk
            hydratedBinder={initialData.activeBinderId}
            clock={clock}
            binders={binders}
            allSections={allSections}
            allPages={allPages}
            allStickyNotes={allStickyNotes}
            initialBinderFilterId="all"
            onMarkRevised={handleMarkPageRevised}
            onSnoozePage={handleSnoozePage}
            onUpdatePageFields={handleUpdatePageFields}
            onCreateStickyNote={handleCreateStickyNote}
            onUpdateStickyNote={handleUpdateStickyNote}
            onDeleteStickyNote={handleDeleteStickyNote}
            onStickyNotesAdded={handleStickyNotesAdded}
            onOpenAISettings={() => setAiSettingsOpen(true)}
            onOpenInBinder={handleOpenInBinderFromRevision}
            onExitRevisionDesk={handleExitRevisionDesk}
          />
        ) : (
          <>
            {/* Sidebar + edge tab: the tab is pinned to the sidebar's right
                edge, so it slides in and out with it. */}
            <div className="binder-drawer no-print relative z-20 h-full shrink-0">
              <div
                id="folio-sidebar"
                inert={!sidebarOpen}
                aria-hidden={!sidebarOpen}
                className={`no-print h-full shrink-0 overflow-hidden transition-[width] duration-200 ease-out motion-reduce:transition-none ${
                  sidebarOpen ? "w-[300px]" : "w-0"
                }`}
              >
                <BinderIndex
                  key={`index-sidebar-${activeBinderId ?? "none"}`}
                  onCreateFromSource={() => setSourceModalOpen(true)}
                  binder={activeBinder}
                  sections={sections}
                  pages={pages}
                  stickyNotes={stickyNotes}
                  activeView={activeView}
                  activePageId={activePageId}
                  onSelectFrontIndex={handleSelectFrontIndex}
                  onSelectPage={handleSelectPage}
                  onCreateSection={handleCreateSection}
                  onRenameSection={handleRenameSection}
                  onChangeSectionColor={handleChangeSectionColor}
                  onDeleteSection={handleDeleteSection}
                  onCreatePage={handleCreatePage}
                  onDeletePage={handleDeletePage}
                  onPreviewPagesReorder={setPages}
                  onCommitPagesReorder={handleCommitPagesReorder}
                  onCommitSectionsReorder={handleCommitSectionsReorder}
                  isPending={isPending}
                />
              </div>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-controls="folio-sidebar"
                aria-expanded={sidebarOpen}
                aria-label={sidebarOpen ? "Hide page list" : "Show page list"}
                title={sidebarOpen ? "Hide page list" : "Show page list"}
                className="group absolute top-1/2 left-full flex h-16 w-6 -translate-y-1/2 items-center justify-center border-[3px] border-l-0 border-ink bg-nb-yellow shadow-nb-sm transition-[width,box-shadow] duration-150 hover:w-7 hover:shadow-nb active:shadow-none"
              >
                <ChevronLeft
                  aria-hidden
                  strokeWidth={3}
                  className={`h-4 w-4 transition-transform duration-300 motion-reduce:transition-none ${
                    sidebarOpen ? "" : "rotate-180"
                  }`}
                />
              </button>
            </div>

            {activeView === "index" && activeBinder ? (
              <FrontIndexSheet
                key={`index-${activeBinder.id}`}
                binder={activeBinder}
                sections={sections}
                pages={pages}
                stickyNotes={stickyNotes}
                onSelectPage={handleSelectPage}
                onUpdateBinderDetails={handleUpdateBinderDetails}
                onImportNotes={(files, ai) =>
                  handleImportNotes(files, activeBinder.id, ai)
                }
                onCreateFirstPage={async () => {
                  await handleCreatePage({
                    binderId: activeBinder.id,
                    sectionId: sections[0]?.id ?? null,
                    title: "Untitled Page",
                  });
                }}
              />
            ) : (
              <PageCanvas
                key={activePage?.id ?? `empty-${activeBinderId ?? "none"}`}
                binder={activeBinder}
                section={activeSection}
                sections={sections}
                page={activePage}
                pageNumber={activePageIndex >= 0 ? activePageIndex + 1 : null}
                stickyNotes={activePageStickyNotes}
                canMoveUp={canMoveUp}
                canMoveDown={canMoveDown}
                onUpdatePageFields={handleUpdatePageFields}
                onMarkPageRevised={handleMarkPageRevised}
                onMovePageToSection={handleMovePageToSection}
                onNudgePage={handleNudgePage}
                onCreateStickyNote={handleCreateStickyNote}
                onUpdateStickyNote={handleUpdateStickyNote}
                onDeleteStickyNote={handleDeleteStickyNote}
                onStickyNotesAdded={handleStickyNotesAdded}
                onOpenAISettings={() => setAiSettingsOpen(true)}
                onCreateFirstPage={async () => {
                  if (!activeBinder) return;
                  await handleCreatePage({
                    binderId: activeBinder.id,
                    sectionId: sections[0]?.id ?? null,
                    title: "Untitled Page",
                  });
                }}
              />
            )}
          </>
        )}
      </div>

      {aiSettingsOpen && (
        <AISettingsModal open onClose={() => setAiSettingsOpen(false)} />
      )}
    </div>
  );
}
