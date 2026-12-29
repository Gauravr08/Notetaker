import { useEffect, useCallback, useRef, useState } from "react";
import { remember, dirty } from "@/lib/drafts";
import type { Page } from "@/db/schema";
import type { PageFieldPatch } from "@/components/PageCanvas";
export type SaveState = "idle" | "dirty" | "saving" | "saved";

export function useAutoSave(
  page: Page | null,
  onUpdatePageFields: (id: number, patch: PageFieldPatch) => Promise<boolean>,
) {
  const [title, setTitle] = useState(page?.title ?? "");
  const [titleSaveState, setTitleSaveState] = useState<SaveState>("idle");
  const [roughSaveState, setRoughSaveState] = useState<SaveState>("idle");
  const [fairSaveState, setFairSaveState] = useState<SaveState>("idle");

  const titleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleDirtyRef = useRef(false);
  const onUpdateRef = useRef(onUpdatePageFields);
  const latestRef = useRef({
    pageId: page?.id ?? null,
    title: page?.title ?? "",
    roughContent: page?.roughContent ?? "",
    fairContent: page?.fairContent ?? "",
  });

  useEffect(() => {
    onUpdateRef.current = onUpdatePageFields;
  }, [onUpdatePageFields]);

  useEffect(() => {
    const latest = latestRef;
    return () => {
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      if (titleDirtyRef.current && latest.current.pageId !== null) {
        titleDirtyRef.current = false;
        void onUpdateRef.current(latest.current.pageId, {
          title: latest.current.title,
        });
      }
    };
  }, []);

  const saveTitle = useCallback(
    async (nextTitle: string) => {
      if (!page) return;
      if (titleTimerRef.current) {
        clearTimeout(titleTimerRef.current);
        titleTimerRef.current = null;
      }
      titleDirtyRef.current = false;
      setTitleSaveState("saving");
      const ok = await onUpdatePageFields(page.id, { title: nextTitle });
      setTitleSaveState(ok && !dirty(page.id, "title") ? "saved" : "dirty");
    },
    [onUpdatePageFields, page],
  );

  const saveRough = useCallback(
    async (html: string) => {
      if (!page) return;
      setRoughSaveState("saving");
      const ok = await onUpdatePageFields(page.id, { roughContent: html });
      setRoughSaveState(
        ok && !dirty(page.id, "roughContent") ? "saved" : "dirty",
      );
      return ok;
    },
    [onUpdatePageFields, page],
  );

  const saveFair = useCallback(
    async (html: string) => {
      if (!page) return;
      setFairSaveState("saving");
      const ok = await onUpdatePageFields(page.id, { fairContent: html });
      setFairSaveState(
        ok && !dirty(page.id, "fairContent") ? "saved" : "dirty",
      );
      return ok;
    },
    [onUpdatePageFields, page],
  );

  function handleTitleChange(nextTitle: string) {
    if (!page) return;
    setTitle(nextTitle);
    latestRef.current.title = nextTitle;
    if (page) remember(page.id, "title", nextTitle);
    titleDirtyRef.current = true;
    setTitleSaveState("dirty");

    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      void saveTitle(latestRef.current.title);
    }, 600);
  }

  return {
    title,
    latestRef,
    titleTimerRef,
    saveRough,
    saveFair,
    saveTitle,
    handleTitleChange,
    titleSaveState,
    roughSaveState,
    fairSaveState,
    setFairSaveState,
    setRoughSaveState,
  };
}
