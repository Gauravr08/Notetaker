type Field = "title" | "roughContent" | "fairContent";
export type Draft = {
  key: string;
  page: number;
  field: Field;
  value: string;
  time: number;
};
let storage: Promise<IDBDatabase> | undefined;
function open() {
  return (storage ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("folio-recovery-" + location.host, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("drafts", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
const pending = new Map<string, Draft>();
const warn = (e: BeforeUnloadEvent) => {
  if (pending.size) e.preventDefault();
};
export function remember(page: number, field: Field, value: string) {
  const key = page + ":" + field;
  const draft = { key, page, field, value, time: Date.now() };
  pending.set(key, draft);
  window.addEventListener("beforeunload", warn);
  void open()
    .then((db) => {
      const tx = db.transaction("drafts", "readwrite");
      tx.onabort = () => window.dispatchEvent(new Event("draft-error"));
      tx.objectStore("drafts").put(draft);
    })
    .catch(() => window.dispatchEvent(new Event("draft-error")));
}
export function dirty(page: number, field: Field) {
  return pending.has(page + ":" + field);
}
export async function clearDraft(d: Draft) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("drafts", "readwrite");
    const table = tx.objectStore("drafts");
    const req = table.get(d.key);
    req.onsuccess = () => {
      if (req.result?.time === d.time && req.result.value === d.value)
        table.delete(d.key);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
export function acknowledge(
  page: number,
  patch: Partial<Record<Field, string>>,
) {
  for (const field of ["title", "roughContent", "fairContent"] as const) {
    const d = pending.get(page + ":" + field);
    if (d && patch[field] === d.value) {
      pending.delete(d.key);
      void clearDraft(d).catch(() => {});
    }
  }
}
export async function drafts() {
  const db = await open();
  return new Promise<Draft[]>((resolve, reject) => {
    const req = db.transaction("drafts").objectStore("drafts").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// A delayed retry must finish before a newer write to the same page.
const saves = new Map<number, Promise<unknown>>();
export function queuedSave<T>(page: number, save: () => Promise<T>) {
  const run = (saves.get(page) ?? Promise.resolve()).then(save, save);
  saves.set(page, run);
  const cleanup = () => {
    if (saves.get(page) === run) saves.delete(page);
  };
  void run.then(cleanup, cleanup);
  return run;
}
