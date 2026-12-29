"use client";

const AI_MODEL_STORAGE_KEY = "folio:ai-model";
const modelListeners = new Set<() => void>();

export function subscribePreferredModel(callback: () => void) {
  modelListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === AI_MODEL_STORAGE_KEY) callback();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    modelListeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function getPreferredModelSnapshot(): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(AI_MODEL_STORAGE_KEY) ?? "";
}

export function getPreferredModelServerSnapshot(): string {
  return "";
}

export function setStoredPreferredModel(modelId: string) {
  const trimmed = modelId.trim();
  if (trimmed) {
    window.localStorage.setItem(AI_MODEL_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(AI_MODEL_STORAGE_KEY);
  }
  for (const listener of modelListeners) {
    listener();
  }
}
