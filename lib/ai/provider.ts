import "server-only";
import { completionStream } from "@/features/ai/stream";

export interface CompletionRequest {
  onToken?: (token: string) => void;
  system: string;
  prompt: string;
  jsonMode?: boolean;
  model?: string;
  signal?: AbortSignal;
  temperature?: number;
}

export interface CompletionResponse {
  text: string;
  model: string;
}

export interface AIProvider {
  readonly id: string;
  isConfigured(): boolean;
  generateCompletion(req: CompletionRequest): Promise<CompletionResponse>;
}

export class AIProviderError extends Error {
  readonly status: number;
  readonly code: "missing_key" | "upstream_error" | "invalid_response";

  constructor(
    message: string,
    options: {
      status?: number;
      code: "missing_key" | "upstream_error" | "invalid_response";
    },
  ) {
    super(message);
    this.name = "AIProviderError";
    this.status = options.status ?? 500;
    this.code = options.code;
  }
}

export function getOpenCodeConfig() {
  const apiKey = (process.env.OPENCODE_API_KEY ?? "").trim();
  const baseUrl = (
    process.env.OPENCODE_BASE_URL || "https://opencode.ai/inference/openai/v1"
  )
    .trim()
    .replace(/\/+$/, "");
  const modelsUrl = (
    process.env.OPENCODE_MODELS_URL || "https://opencode.ai/inference/v1/models"
  ).trim();
  const defaultModel = (
    process.env.OPENCODE_MODEL || "deepseek-v4.1-flash-free"
  ).trim();

  return {
    apiKey,
    baseUrl,
    modelsUrl,
    defaultModel,
    hasApiKey: apiKey.length > 0,
  };
}

const recent: number[] = [];
export class OpenCodeProvider implements AIProvider {
  readonly id = "opencode";

  isConfigured(): boolean {
    return getOpenCodeConfig().hasApiKey;
  }

  async generateCompletion(
    req: CompletionRequest,
  ): Promise<CompletionResponse> {
    const config = getOpenCodeConfig();
    if (!config.hasApiKey) {
      throw new AIProviderError(
        "OPENCODE_API_KEY is not configured. Add your key in .env.local (then restart the dev server) or open AI Settings to inspect configuration.",
        { status: 400, code: "missing_key" },
      );
    }

    const now = Date.now();
    while (recent.length && recent[0] <= now - 60000) recent.shift();
    if (recent.length >= 30)
      throw new AIProviderError("AI limit reached. Try again in a minute.", {
        status: 429,
        code: "upstream_error",
      });
    recent.push(now);
    const model = req.model?.trim() || config.defaultModel;
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.prompt },
      ],
      temperature: req.temperature ?? 0.3,
    };

    if (req.onToken) body.stream = true;
    if (req.jsonMode) {
      body.response_format = { type: "json_object" };
    }

    let response: Response;
    try {
      response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.any([
          AbortSignal.timeout(60000),
          ...(req.signal ? [req.signal] : []),
        ]),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network request failed";
      throw new AIProviderError(`Could not reach OpenCode API: ${msg}`, {
        status: 502,
        code: "upstream_error",
      });
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      let detail = errBody;
      try {
        const parsed = JSON.parse(errBody) as {
          error?: { message?: string };
          message?: string;
        };
        detail = parsed?.error?.message || parsed?.message || errBody;
      } catch {
        // Keep raw text fallback
      }
      if (response.status === 401 || response.status === 403) {
        throw new AIProviderError(
          "Your OpenCode API key has expired or is invalid. Create a new key at opencode.ai/console, set it as OPENCODE_API_KEY in .env.local, then restart the dev server.",
          { status: 401, code: "missing_key" },
        );
      }
      throw new AIProviderError(
        `OpenCode API error (${response.status}): ${detail || response.statusText}`,
        {
          status: response.status >= 400 ? response.status : 502,
          code: "upstream_error",
        },
      );
    }

    if (
      req.onToken &&
      response.body &&
      response.headers.get("content-type")?.includes("text/event-stream")
    ) {
      return {
        model,
        text: await completionStream(response.body, req.onToken),
      };
    }
    const payload = (await response.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string | null } }>;
    };

    const text = payload?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) {
      throw new AIProviderError("OpenCode API returned an empty completion.", {
        status: 502,
        code: "invalid_response",
      });
    }

    return {
      text: text.trim(),
      model: payload.model || model,
    };
  }
}

export function getAIProvider(): AIProvider {
  return new OpenCodeProvider();
}

export function parseJsonFromAI<T>(rawText: string): T {
  let cleaned = rawText.trim();
  const fenced = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) {
    cleaned = fenced[1].trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new AIProviderError(
      "AI response was not valid JSON. Please try again.",
      { status: 502, code: "invalid_response" },
    );
  }
}

/**
 * Strips unsafe tags, event-handler attributes, and javascript: URLs
 * from AI-generated HTML before rendering in TipTap.
 */
export function sanitizeFairHtml(html: string): string {
  let out = html.trim();
  // Remove dangerous block elements completely
  out = out.replace(
    /<(script|style|iframe|object|embed|svg|math|link|meta|base|form)\b[^>]*>[\s\S]*?<\/\1>/gi,
    "",
  );
  out = out.replace(
    /<(script|style|iframe|object|embed|link|meta|base|input|button)\b[^>]*\/?>/gi,
    "",
  );
  // Strip inline event handlers (onclick, onerror, etc.) and style attributes
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/\s+style\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Strip javascript: / data: URLs in href/src
  out = out.replace(
    /\s+(href|src)\s*=\s*(?:"\s*(?:javascript|data):[^"]*"|'\s*(?:javascript|data):[^']*')/gi,
    "",
  );
  return out.trim();
}
