"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Pipette } from "lucide-react";
import { readableTextOn } from "@/lib/constants";
import { cn } from "./primitives";

/* ------------------------------------------------------------------ */
/* Colour maths (HSL <-> hex)                                          */
/* ------------------------------------------------------------------ */

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`.toUpperCase();
}

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function normalizeHex(value: string): string | null {
  let v = value.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(v)) v = v.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : null;
}

/** Lightness range of the colour field, top (light) to bottom (dark). */
const L_TOP = 92;
const L_BOTTOM = 18;

/* ------------------------------------------------------------------ */
/* Picker                                                              */
/* ------------------------------------------------------------------ */

/**
 * Fixed swatches plus a colour field: hover to preview, click (or drag)
 * to choose. A saturation slider and hex box allow any colour.
 */
export function ColorPicker({
  presets,
  value,
  onChange,
  label,
  onPreview,
}: {
  presets: readonly { name: string; hex: string }[];
  value: string;
  onChange: (hex: string) => void;
  label: string;
  /** Called with the hovered colour (null when the pointer leaves). */
  onPreview?: (hex: string | null) => void;
}) {
  const start = hexToHsl(value) ?? { h: 45, s: 90, l: 60 };
  const [sat, setSat] = useState(Math.max(start.s, 0));
  const [hover, setHover] = useState<string | null>(null);
  /** Text being typed in the hex box (null when not editing). */
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onPreview?.(hover);
  }, [hover, onPreview]);


  const current = hexToHsl(value);
  const isPreset = presets.some((p) => p.hex.toLowerCase() === value.toLowerCase());
  const shown = hover ?? value;

  function colorAt(clientX: number, clientY: number): string | null {
    const el = fieldRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    return hslToHex(Math.round(x * 360), sat, Math.round(L_TOP - y * (L_TOP - L_BOTTOM)));
  }

  function nudge(dh: number, dl: number) {
    const base = current ?? { h: 0, s: sat, l: 55 };
    const h = (base.h + dh + 360) % 360;
    const l = Math.min(L_TOP, Math.max(L_BOTTOM, base.l + dl));
    onChange(hslToHex(h, sat, l));
  }

  // Marker position for the chosen colour (only if it fits this field).
  const marker =
    current && Math.abs(current.s - sat) <= 3 && current.l >= L_BOTTOM - 1 && current.l <= L_TOP + 1
      ? { left: `${(current.h / 360) * 100}%`, top: `${((L_TOP - current.l) / (L_TOP - L_BOTTOM)) * 100}%` }
      : null;

  return (
    <div className="space-y-3">
      {/* Fixed colours */}
      <div role="radiogroup" aria-label={`${label}: quick colours`} className="flex flex-wrap gap-2">
        {presets.map((c) => {
          const active = c.hex.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={c.hex}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={c.name}
              title={c.name}
              onClick={() => {
                onChange(c.hex);
                const hsl = hexToHsl(c.hex);
                if (hsl && hsl.s > 10) setSat(hsl.s);
              }}
              onMouseEnter={() => setHover(c.hex)}
              onMouseLeave={() => setHover(null)}
              className={cn(
                "flex h-8 w-8 items-center justify-center border-2 border-ink transition-transform",
                active
                  ? "translate-x-[2px] translate-y-[2px] outline-2 outline-offset-2 outline-ink"
                  : "shadow-nb-xs hover:-translate-x-px hover:-translate-y-px"
              )}
              style={{ backgroundColor: c.hex }}
            >
              {active && <Check className="h-4 w-4" strokeWidth={3} style={{ color: readableTextOn(c.hex) }} />}
            </button>
          );
        })}
      </div>

      {/* Colour field: x = hue, y = light → dark */}
      <div
        ref={fieldRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label}: colour field. Arrow keys change hue and lightness.`}
        aria-valuenow={current?.h ?? 0}
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuetext={value}
        className="relative h-28 w-full cursor-crosshair touch-none border-2 border-ink shadow-nb-xs focus-visible:outline-3 focus-visible:outline-offset-2"
        style={{
          background: [
            `linear-gradient(to bottom, hsl(0 0% 100% / 0.85), hsl(0 0% 100% / 0) 45%, hsl(0 0% 0% / 0) 55%, hsl(0 0% 0% / 0.8))`,
            `linear-gradient(to right, ${[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360]
              .map((h) => `hsl(${h} ${sat}% 55%)`)
              .join(", ")})`,
          ].join(", "),
        }}
        onPointerMove={(e) => {
          const c = colorAt(e.clientX, e.clientY);
          if (!c) return;
          if (dragging) onChange(c);
          else setHover(c);
        }}
        onPointerLeave={() => {
          if (!dragging) setHover(null);
        }}
        onPointerDown={(e) => {
          const c = colorAt(e.clientX, e.clientY);
          if (!c) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          onChange(c);
        }}
        onPointerUp={(e) => {
          setDragging(false);
          e.currentTarget.releasePointerCapture(e.pointerId);
          setHover(null);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 3;
          if (e.key === "ArrowLeft") nudge(-step, 0);
          else if (e.key === "ArrowRight") nudge(step, 0);
          else if (e.key === "ArrowUp") nudge(0, step);
          else if (e.key === "ArrowDown") nudge(0, -step);
          else return;
          e.preventDefault();
        }}
      >
        {marker && (
          <span
            aria-hidden
            className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 border-2 border-white shadow-[0_0_0_2px_#111]"
            style={{ ...marker, backgroundColor: value }}
          />
        )}
      </div>

      {/* Saturation + preview + hex */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-[160px] flex-1 items-center gap-2 font-mono text-[11px] font-bold uppercase text-muted">
          Vivid
          <input
            type="range"
            min={0}
            max={100}
            value={sat}
            onChange={(e) => {
              const s = Number(e.target.value);
              setSat(s);
              if (current) onChange(hslToHex(current.h, s, current.l));
            }}
            aria-label={`${label}: saturation`}
            className="h-2 flex-1 cursor-pointer accent-ink"
          />
        </label>
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex h-9 w-14 items-center justify-center border-2 border-ink font-mono text-[10px] font-bold"
            style={{ backgroundColor: shown, color: readableTextOn(shown) }}
          >
            {hover ? "hover" : isPreset ? "" : "custom"}
          </span>
          <label className="relative">
            <Pipette className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={hover ?? hexDraft ?? value.toUpperCase()}
              onFocus={() => setHexDraft(value.toUpperCase())}
              onChange={(e) => {
                setHexDraft(e.target.value);
                const hex = normalizeHex(e.target.value);
                if (hex) onChange(hex);
              }}
              onBlur={() => setHexDraft(null)}
              spellCheck={false}
              maxLength={7}
              aria-label={`${label}: hex code`}
              className="nb-input !h-9 !w-[108px] !py-0 !pl-7 font-mono text-[13px] uppercase"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
