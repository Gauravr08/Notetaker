import { useEffect, useState } from "react";
import { selectPageAction } from "@/app/actions";
import type { Page } from "@/db/schema";
export function useStudyPage(summary: Page | null, binder: number | null) {
  const [record, set] = useState<Page>();
  const [failed, fail] = useState<number>();
  const id = summary && summary.binderId !== binder ? summary.id : null;
  const stamp = summary?.updatedAt.getTime();
  useEffect(() => {
    if (id === null) return;
    let active = true;
    selectPageAction(id)
      .then((res) => {
        if (active) {
          if (res.ok) set(res.data);
          else fail(id);
        }
      })
      .catch(() => {
        if (active) fail(id);
      });
    return () => {
      active = false;
    };
  }, [id, stamp]);
  if (!summary || id === null) return { page: summary };
  if (record?.id === id) return { page: record };
  return { page: null, loading: true, failed: failed === id };
}
