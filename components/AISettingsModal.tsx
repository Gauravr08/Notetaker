"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  getPreferredModelServerSnapshot,
  getPreferredModelSnapshot,
  setStoredPreferredModel,
  subscribePreferredModel,
} from "@/lib/ai/clientPrefs";
import { Modal } from "./ui/overlays";
import { Button } from "./ui/primitives";

interface AISettingsModalProps {
  open: boolean;
  onClose: () => void;
}

interface ModelsResponse {
  configured: boolean;
  /** The key is set but OpenCode rejected it (expired / revoked). */
  keyRejected?: boolean;
  defaultModel: string;
  models: Array<{ id: string; name: string; free?: boolean }>;
  error?: string;
}

export function AISettingsModal({ open, onClose }: AISettingsModalProps) {
  const storedModel = useSyncExternalStore(
    subscribePreferredModel,
    getPreferredModelSnapshot,
    getPreferredModelServerSnapshot
  );

  const [loading, setLoading] = useState(true);
  const [statusData, setStatusData] = useState<ModelsResponse | null>(null);
  const [customModel, setCustomModel] = useState(storedModel);
  const [savedNotice, setSavedNotice] = useState(false);

  const fetchModels = useCallback(async () => {
    try {
      const res = await fetch("/api/ai/models", { cache: "no-store" });
      return (await res.json()) as ModelsResponse;
    } catch {
      return {
        configured: false,
        defaultModel: "deepseek-v4.1-flash-free",
        models: [
          {
            id: "deepseek-v4.1-flash-free",
            name: "deepseek-v4.1-flash-free",
          },
        ],
        error: "Could not reach /api/ai/models.",
      };
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchModels().then((data) => {
      if (!active) return;
      setStatusData(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [open, fetchModels]);

  async function handleRefresh() {
    setLoading(true);
    const data = await fetchModels();
    setStatusData(data);
    setLoading(false);
  }

  const effectiveDefault =
    statusData?.defaultModel || "deepseek-v4.1-flash-free";

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStoredPreferredModel(customModel);
    setSavedNotice(true);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="OpenCode AI Settings"
      width="max-w-lg"
    >
      <div className="space-y-5">
        {/* Connection Status Banner */}
        <div
          className={`flex items-start gap-3 border-2 border-ink p-3.5 ${
            statusData?.configured ? "bg-nb-green-soft" : "bg-nb-yellow-soft"
          }`}
        >
          {loading && !statusData ? (
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" />
          ) : statusData?.configured ? (
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-ink"
              strokeWidth={2.5}
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-ink"
              strokeWidth={2.5}
            />
          )}
          <div className="min-w-0 flex-1 text-[13px] leading-snug">
            {statusData?.configured ? (
              <>
                <p className="font-bold uppercase">
                  OPENCODE_API_KEY connected
                </p>
                <p className="mt-0.5 text-muted">
                  Ready for Organize Fair, Spot Gaps, and Revision Quiz Me.
                </p>
              </>
            ) : (
              <>
                <p className="font-bold uppercase">
                  OPENCODE_API_KEY not configured
                </p>
                <p className="mt-1 text-muted">
                  Paste your key into{" "}
                  <code className="border border-ink bg-surface px-1 font-mono text-[11px]">
                    folio-notes/.env.local
                  </code>{" "}
                  and restart the dev server. All manual binder features work
                  without a key.
                </p>
              </>
            )}
          </div>
          <Button
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={loading}
            title="Refresh OpenCode models"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              strokeWidth={2.5}
            />
          </Button>
        </div>

        {statusData?.error && (
          <p className="border-2 border-ink bg-nb-pink-soft px-3 py-2 font-mono text-[12px]">
            {statusData.error}
          </p>
        )}

        {statusData?.keyRejected && (
          <p className="mb-4 border-2 border-ink bg-nb-pink-soft p-3 text-[13px]">
            <strong>Your API key has expired or is invalid.</strong> Create a
            new key at opencode.ai/console, set it as{" "}
            <code className="font-mono">OPENCODE_API_KEY</code> in{" "}
            <code className="font-mono">.env.local</code>, then restart the dev
            server.
          </p>
        )}

        {/* Model Picker Form */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-2">
            <label className="nb-label block" htmlFor="opencode-model-select">
              Available OpenCode models
            </label>
            <select
              id="opencode-model-select"
              value={customModel || effectiveDefault}
              onChange={(e) => {
                setCustomModel(e.target.value);
                setSavedNotice(false);
              }}
              className="nb-input font-mono text-[13px]"
            >
              {(
                statusData?.models ?? [
                  { id: effectiveDefault, name: effectiveDefault },
                ]
              ).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.free ? "FREE · " : ""}
                  {m.name === m.id ? m.id : `${m.name} (${m.id})`}
                </option>
              ))}
            </select>
            <p className="font-mono text-[11px] text-muted">
              Only text chat models that work with Folio are listed.
            </p>
          </div>

          <div className="space-y-2">
            <label className="nb-label block" htmlFor="opencode-model-custom">
              Preferred model ID (optional override)
            </label>
            <input
              id="opencode-model-custom"
              type="text"
              value={customModel}
              onChange={(e) => {
                setCustomModel(e.target.value);
                setSavedNotice(false);
              }}
              placeholder={effectiveDefault}
              className="nb-input font-mono text-[13px]"
            />
            <p className="font-mono text-[11px] text-muted">
              Leave blank to use server default ({effectiveDefault}).
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="font-mono text-[12px] font-bold">
              {savedNotice && (
                <span className="inline-flex items-center gap-1 border border-ink bg-nb-green-soft px-2 py-0.5">
                  <Sparkles className="h-3 w-3" />
                  Saved model preference
                </span>
              )}
            </span>
            <div className="flex items-center gap-2">
              <Button onClick={onClose}>Close</Button>
              <Button type="submit" variant="primary">
                Save model
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Modal>
  );
}
