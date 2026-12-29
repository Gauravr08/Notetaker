import { NextResponse } from "next/server";
import { getOpenCodeConfig } from "@/lib/ai/provider";

export interface AIModelInfo {
  id: string;
  name: string;
  /** Costs nothing per token on OpenCode. */
  free?: boolean;
}

/**
 * Folio calls /chat/completions, so only chat models served on that API can
 * work. Image, video, speech, embedding models and chat models that only
 * speak another API (responses, messages, ...) are left out.
 */
function isUsableChatModel(rec: Record<string, unknown>): boolean {
  if (typeof rec.type === "string" && rec.type !== "chat") return false;
  const api = rec.api;
  if (api && typeof api === "object" && !("chat-completions" in api)) {
    return false;
  }
  return true;
}

function isFreeModel(rec: Record<string, unknown>): boolean {
  const text = (rec.cost as { text?: { input?: { price?: unknown }; output?: { price?: unknown } } } | undefined)?.text;
  return text?.input?.price === 0 && text?.output?.price === 0;
}

export async function GET() {
  const config = getOpenCodeConfig();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (config.hasApiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  try {
    let res = await fetch(config.modelsUrl, {
      method: "GET",
      headers,
      cache: "no-store",
    });

    // The model list is public: if the key is rejected, still list models
    // but report the key problem.
    let keyRejected = false;
    if ((res.status === 401 || res.status === 403) && headers.Authorization) {
      keyRejected = true;
      res = await fetch(config.modelsUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
    }

    if (!res.ok) {
      return NextResponse.json({
        configured: config.hasApiKey,
        defaultModel: config.defaultModel,
        models: [{ id: config.defaultModel, name: config.defaultModel }],
        error: `Could not fetch models (${res.status} ${res.statusText}).`,
      });
    }

    const payload = (await res.json()) as unknown;
    const rawList = Array.isArray(payload)
      ? payload
      : Array.isArray((payload as { data?: unknown[] })?.data)
        ? (payload as { data: unknown[] }).data
        : Array.isArray((payload as { models?: unknown[] })?.models)
          ? (payload as { models: unknown[] }).models
          : [];

    const models: AIModelInfo[] = [];
    const seen = new Set<string>();

    for (const item of rawList) {
      if (typeof item === "string") {
        if (!seen.has(item)) {
          seen.add(item);
          models.push({ id: item, name: item });
        }
      } else if (item && typeof item === "object") {
        const rec = item as Record<string, unknown>;
        const id =
          typeof rec.id === "string"
            ? rec.id
            : typeof rec.slug === "string"
              ? rec.slug
              : "";
        if (!id || seen.has(id) || !isUsableChatModel(rec)) continue;
        seen.add(id);
        const name =
          typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : id;
        models.push({ id, name, free: isFreeModel(rec) });
      }
    }

    // Free models first, then alphabetical.
    models.sort(
      (a, b) =>
        Number(b.free ?? false) - Number(a.free ?? false) ||
        a.name.localeCompare(b.name)
    );

    if (!seen.has(config.defaultModel)) {
      models.unshift({ id: config.defaultModel, name: config.defaultModel });
    }

    return NextResponse.json({
      configured: config.hasApiKey,
      keyRejected,
      defaultModel: config.defaultModel,
      models,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    return NextResponse.json({
      configured: config.hasApiKey,
      defaultModel: config.defaultModel,
      models: [{ id: config.defaultModel, name: config.defaultModel }],
      error: `Could not reach OpenCode models endpoint: ${msg}`,
    });
  }
}
